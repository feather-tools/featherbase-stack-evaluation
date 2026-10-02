// The one row-save path (design.md §2.5): the table's own rules, checked over a whole set
// of rows at once, then written in batches with versions and history. Only
// rows-to-fix/saveIntoTable calls saveRows.
import { sql } from 'drizzle-orm'
import { normalise } from '../../shared/normalise'
import type { Stored } from '../../shared/types'
import type { Problem } from '../../shared/wording'
import type { LinkIndex, Reading } from '../cells'
import type { Executor, Tx } from '../db/client'
import { recordHistory } from '../db/schema'
import { getDesign, physical, physicalColumn, physicalName, type TableDesign } from '../designs'

/** A column as the check sees it: `key` is the column id, or "new:<n>" for a table not yet created. */
export type CheckColumn = { key: string; name: string; required: boolean; unique: boolean }
export type CheckTarget = { columns: CheckColumn[]; tableName: string; design?: TableDesign }

export type RowIntent<R = unknown> = {
  ref: R
  rowNumber: number
  action: 'add' | 'update' | 'add-or-update'
  matchColumn?: string
  values: Record<string, Reading>
  /** a note for this row's history, such as "Quantity rounded from 3.5" */
  note?: string
}

export type RowOutcome<R = unknown> = {
  ref: R
  /** the intent's position in the set */
  index: number
  rowNumber: number
  kind: 'add' | 'update' | 'unchanged' | 'fix'
  resolvedAction: 'add' | 'update'
  matchedRecordId?: number
  problems: Problem[]
  /** the values to write, by column key (blank cells left out) */
  values: Record<string, Stored>
}

export type SavedOutcome<R = unknown> = RowOutcome<R> & { recordId?: number }

export const targetOf = (design: TableDesign): CheckTarget => ({
  tableName: design.name,
  design,
  columns: design.columns.map((c) => ({ key: String(c.id), name: c.name, required: c.required, unique: c.unique })),
})

/** The preview's check: reads only, writes nothing, consumes no record number. */
export async function checkRows<R>(db: Executor, target: CheckTarget, intents: RowIntent<R>[]): Promise<RowOutcome<R>[]> {
  const existing = await loadNamedKeys(db, target, intents)
  return check(target, intents, existing)
}

/** Save every intent: the caller holds the table lock and passes them all at once. */
export async function saveRows<R>(
  tx: Tx, design: TableDesign, intents: RowIntent<R>[], actorId: string,
  meta: { importId?: number; note?: string; onBatch?: (done: number) => Promise<void> } = {},
): Promise<SavedOutcome<R>[]> {
  const target = targetOf(design)
  const outcomes: SavedOutcome<R>[] = check(target, intents, await loadNamedKeys(tx, target, intents))
  const table = physical(design)
  const BATCH = 1000
  for (let start = 0; start < outcomes.length; start += BATCH) {
    const batch = outcomes.slice(start, start + BATCH)
    const adds = batch.filter((o) => o.kind === 'add')
    if (adds.length) {
      const rows = adds.map((o) => {
        const row: Record<string, unknown> = { _created_by: actorId }
        for (const [k, v] of Object.entries(o.values)) row[physicalColumn(Number(k))] = v
        return row
      })
      const ids = await tx.insert(table).values(rows as never).returning({ id: (table as any).id })
      // counts come from the rows actually written
      if (ids.length !== adds.length) throw new Error(`Wrote ${ids.length} of ${adds.length} rows`)
      adds.forEach((o, i) => (o.recordId = ids[i].id as number))
      await tx.insert(recordHistory).values(adds.map((o) => ({
        tableId: design.id, recordId: o.recordId!, version: 1, kind: 'added', changes: o.values,
        note: intents[o.index]?.note ?? meta.note ?? null, importId: meta.importId ?? null, by: actorId,
      })))
    }
    if (meta.onBatch) await meta.onBatch(Math.min(start + BATCH, outcomes.length))
  }
  return outcomes
}

type Existing = Map<string, Map<string, number>> // column key -> normalised value -> record id

const keyText = (v: Stored) => normalise(Array.isArray(v) ? v.join(',') : String(v))

/** Load only the stored key and unique values these rows name (= ANY), design.md §2.5. */
async function loadNamedKeys(db: Executor, target: CheckTarget, intents: RowIntent[]): Promise<Existing> {
  const existing: Existing = new Map()
  if (!target.design) return existing
  for (const col of target.columns.filter((c) => c.unique)) {
    const named = new Set<string>()
    for (const i of intents) {
      const r = i.values[col.key]
      if (r?.kind === 'value') named.add(keyText(r.value))
    }
    const found = new Map<string, number>()
    if (named.size) {
      const c = sql.identifier(physicalColumn(Number(col.key)))
      const res = await db.execute<{ id: string; n: string }>(sql`select id, fb_norm(${c}::text) as n
        from ${sql.identifier(physicalName(target.design.id))} where fb_norm(${c}::text) = any(${sql.param([...named])}::text[])`)
      for (const row of res.rows) found.set(row.n, Number(row.id))
    }
    existing.set(col.key, found)
  }
  return existing
}

function check<R>(target: CheckTarget, intents: RowIntent<R>[], existing: Existing): RowOutcome<R>[] {
  const seen = new Map<string, Map<string, number>>() // column key -> normalised value -> first row number
  for (const c of target.columns) if (c.unique) seen.set(c.key, new Map())

  return intents.map((intent, index) => {
    // a row's value problems first, then the table's rules (Reasons: "A row with two bad cells")
    const problems: Problem[] = []
    const ruleProblems: Problem[] = []
    const values: Record<string, Stored> = {}
    for (const col of target.columns) {
      const r = intent.values[col.key]
      if (!r || r.kind === 'blank') {
        if (col.required) ruleProblems.push({ columnId: col.key, column: col.name, code: 'blank' })
        continue
      }
      if (r.kind === 'misfit') {
        problems.push({ columnId: col.key, column: col.name, value: r.written, code: r.misfit.code, params: r.misfit.params })
        continue
      }
      values[col.key] = r.value
      if (col.unique) {
        const k = keyText(r.value)
        const shown = Array.isArray(r.value) ? r.value.join(', ') : String(r.value)
        const firstRow = seen.get(col.key)!.get(k)
        if (firstRow !== undefined) ruleProblems.push({ columnId: col.key, column: col.name, value: shown, code: 'repeated_in_file', params: { row: firstRow } })
        else if (existing.get(col.key)?.has(k)) ruleProblems.push({ columnId: col.key, column: col.name, value: shown, code: 'already_exists' })
      }
    }
    // a row's key values count as seen once it has been checked, so later rows repeat it
    for (const col of target.columns) {
      const v = values[col.key]
      if (col.unique && v !== undefined) {
        const k = keyText(v)
        if (!seen.get(col.key)!.has(k)) seen.get(col.key)!.set(k, intent.rowNumber)
      }
    }
    problems.push(...ruleProblems)
    return {
      ref: intent.ref, index, rowNumber: intent.rowNumber, problems, values,
      kind: problems.length ? 'fix' : 'add', resolvedAction: 'add',
    }
  })
}

// ---- links ----

/** A record's label: its display column, else its key column, else its number. */
function labelColumn(design: TableDesign) {
  return design.columns.find((c) => c.id === design.displayColumnId) ?? design.columns.find((c) => c.id === design.keyColumnId)
}

/** The linked table's records that these texts name, by key and by display column (Links). */
export async function linkIndexFor(db: Executor, design: TableDesign, texts: string[]): Promise<LinkIndex> {
  const index: LinkIndex = { tableName: design.name, byKey: new Map(), byDisplay: new Map(), labelOf: new Map() }
  const named = [...new Set(texts.map((t) => t.trim().toLowerCase()).filter(Boolean))]
  const key = design.columns.find((c) => c.id === design.keyColumnId)
  const disp = design.columns.find((c) => c.id === design.displayColumnId)
  if (!named.length || (!key && !disp)) return index
  const expr = (c?: { id: number }) => (c ? sql`lower(trim(${sql.identifier(physicalColumn(c.id))}::text))` : sql`null`)
  const label = labelColumn(design)
  const res = await db.execute<{ id: string; k: string | null; d: string | null; label: string | null }>(sql`
    select id, ${expr(key)} as k, ${expr(disp)} as d, ${label ? sql.identifier(physicalColumn(label.id)) : sql`null`}::text as label
    from ${sql.identifier(physicalName(design.id))}
    where ${expr(key)} = any(${sql.param(named)}::text[]) or ${expr(disp)} = any(${sql.param(named)}::text[])`)
  const push = (m: Map<string, number[]>, k: string | null, id: number) => { if (k !== null) m.set(k, [...(m.get(k) ?? []), id]) }
  for (const r of res.rows) {
    const id = Number(r.id)
    push(index.byKey, r.k, id)
    push(index.byDisplay, r.d, id)
    index.labelOf.set(id, r.label ?? String(id))
  }
  return index
}

/** Labels of linked records, for showing link columns. */
async function linkLabels(db: Executor, design: TableDesign, rows: RecordRow[]) {
  const labels: Record<string, Record<number, string>> = {}
  for (const c of design.columns.filter((c) => c.type === 'link' && c.settings.linkTableId)) {
    const ids = [...new Set(rows.map((r) => r.values[String(c.id)]).filter((v): v is number => typeof v === 'number'))]
    if (!ids.length) continue
    const linked = await getDesign(db, c.settings.linkTableId!)
    const label = labelColumn(linked)
    const res = await db.execute<{ id: string; label: string | null }>(sql`select id, ${label ? sql.identifier(physicalColumn(label.id)) : sql`id`}::text as label
      from ${sql.identifier(physicalName(linked.id))} where id = any(${sql.param(ids)}::bigint[])`)
    labels[String(c.id)] = Object.fromEntries(res.rows.map((r) => [Number(r.id), r.label ?? r.id]))
  }
  return labels
}

// ---- reading records for the table view ----

export type RecordRow = { id: number; version: number; values: Record<string, Stored | null> }

export async function listRecords(db: Executor, design: TableDesign, page: { offset: number; limit: number }) {
  const t = sql.identifier(physicalName(design.id))
  const [{ count }] = (await db.execute<{ count: string }>(sql`select count(*) from ${t}`)).rows
  const res = await db.execute<Record<string, unknown>>(sql`select * from ${t} order by id limit ${page.limit} offset ${page.offset}`)
  const rows = res.rows.map((r) => toRecordRow(design, r))
  return { total: Number(count), rows, labels: await linkLabels(db, design, rows) }
}

function toRecordRow(design: TableDesign, r: Record<string, unknown>): RecordRow {
  const values: Record<string, Stored | null> = {}
  for (const c of design.columns) {
    // raw execute returns dates and timestamps as strings (the session runs in UTC)
    let v = r[physicalColumn(c.id)] as Stored | null
    if (c.type === 'link' && v !== null) v = Number(v)
    else if (c.type === 'datetime' && typeof v === 'string') v = new Date(v).toISOString()
    values[String(c.id)] = v as Stored | null
  }
  return { id: Number(r.id), version: Number(r._version), values }
}
