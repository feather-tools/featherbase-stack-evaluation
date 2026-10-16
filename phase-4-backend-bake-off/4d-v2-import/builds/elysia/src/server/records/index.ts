// The one row-save path (design.md §2.5): the table's own rules, checked over a whole set
// of rows at once, then written in batches with versions and history. Only
// rows-to-fix/saveIntoTable calls saveRows.
import { eq, sql } from 'drizzle-orm'
import { normalise } from '../../shared/normalise'
import type { ColumnType, Stored } from '../../shared/types'
import { Decimal } from '../cells/numbers'
import type { Problem } from '../../shared/wording'
import type { LinkIndex, Reading } from '../cells'
import type { Executor, Tx } from '../db/client'
import { recordHistory } from '../db/schema'
import { getDesign, physical, physicalColumn, physicalName, type TableDesign } from '../designs'

/** A column as the check sees it: `key` is the column id, or "new:<n>" for a table not yet created. */
export type CheckColumn = { key: string; name: string; required: boolean; unique: boolean; type?: ColumnType }
export type CheckTarget = { columns: CheckColumn[]; tableName: string; design?: TableDesign }

export type RowIntent<R = unknown> = {
  ref: R
  rowNumber: number
  action: 'add' | 'update' | 'add-or-update'
  matchColumn?: string
  values: Record<string, Reading>
  /** a note for this row's history, such as "Quantity rounded from 3.5" */
  note?: string
  /** the import this row belongs to, for its history (a waiting row keeps its import's) */
  importId?: number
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
  /** the values to write, by column key (blank cells left out; for an update, only what changes) */
  values: Record<string, Stored>
  /** for an update: the stored values it replaces */
  previous?: Record<string, Stored | null>
}

export type SavedOutcome<R = unknown> = RowOutcome<R> & { recordId?: number }

export const targetOf = (design: TableDesign): CheckTarget => ({
  tableName: design.name,
  design,
  columns: design.columns.map((c) => ({ key: String(c.id), name: c.name, required: c.required, unique: c.unique, type: c.type })),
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
        note: intents[o.index]?.note ?? meta.note ?? null, importId: intents[o.index]?.importId ?? meta.importId ?? null, by: actorId,
      })))
    }
    for (const o of batch.filter((o) => o.kind === 'update')) {
      const set: Record<string, unknown> = { _version: sql`_version + 1`, _updated_by: actorId, _updated_at: sql`now()` }
      for (const [k, v] of Object.entries(o.values)) set[physicalColumn(Number(k))] = v
      const [row] = await tx.update(table).set(set as never).where(eq((table as any).id, o.matchedRecordId!)).returning({ version: (table as any)._version })
      if (!row) throw new Error(`Record ${o.matchedRecordId} vanished during the save`)
      o.recordId = o.matchedRecordId
      await tx.insert(recordHistory).values({
        tableId: design.id, recordId: o.matchedRecordId!, version: row.version as number, kind: 'updated',
        changes: Object.fromEntries(Object.keys(o.values).map((k) => [k, { from: o.previous?.[k] ?? null, to: o.values[k] }])),
        note: intents[o.index]?.note ?? meta.note ?? null, importId: intents[o.index]?.importId ?? meta.importId ?? null, by: actorId,
      })
    }
    if (meta.onBatch) await meta.onBatch(Math.min(start + BATCH, outcomes.length))
  }
  return outcomes
}

type Existing = {
  /** column key -> normalised value -> record id, for the key and unique values these rows name */
  keys: Map<string, Map<string, number>>
  /** the records these rows match, by id: for unchanged rows and blanks that keep stored values */
  matched: Map<number, Record<string, Stored | null>>
}

const keyText = (v: Stored) => normalise(Array.isArray(v) ? v.join(',') : String(v))
const isStored = (key: string) => /^\d+$/.test(key) // "new:<n>" columns don't exist yet

/** Load only the stored key and unique values these rows name (= ANY), and the records they match (design.md §2.5). */
async function loadNamedKeys(db: Executor, target: CheckTarget, intents: RowIntent[]): Promise<Existing> {
  const existing: Existing = { keys: new Map(), matched: new Map() }
  if (!target.design) return existing
  for (const col of target.columns.filter((c) => c.unique && isStored(c.key))) {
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
    existing.keys.set(col.key, found)
  }
  const ids = new Set<number>()
  for (const i of intents) {
    if (i.action === 'add' || !i.matchColumn) continue
    const r = i.values[i.matchColumn]
    const id = r?.kind === 'value' ? existing.keys.get(i.matchColumn)?.get(keyText(r.value)) : undefined
    if (id !== undefined) ids.add(id)
  }
  if (ids.size) {
    const res = await db.execute<Record<string, unknown>>(sql`select * from ${sql.identifier(physicalName(target.design.id))} where id = any(${sql.param([...ids])}::bigint[])`)
    for (const row of res.rows) existing.matched.set(Number(row.id), toRecordRow(target.design, row).values)
  }
  return existing
}

/** Whether a value read from the file equals the stored one, by the column's type. */
function same(type: ColumnType | undefined, a: Stored, b: Stored | null | undefined): boolean {
  if (b === null || b === undefined) return false
  if (type === 'whole_number' || type === 'number' || type === 'currency' || type === 'percent') return new Decimal(String(a)).equals(String(b))
  if (type === 'datetime') return new Date(String(a)).getTime() === new Date(String(b)).getTime()
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b)
  return a === b
}

function check<R>(target: CheckTarget, intents: RowIntent<R>[], existing: Existing): RowOutcome<R>[] {
  const seen = new Map<string, Map<string, number>>() // column key -> normalised value -> first row number
  for (const c of target.columns) if (c.unique) seen.set(c.key, new Map())

  return intents.map((intent, index) => {
    // a row's value problems first, then the table's rules (Reasons: "A row with two bad cells")
    const problems: Problem[] = []
    const ruleProblems: Problem[] = []
    const values: Record<string, Stored> = {}

    // which record an update matches, on the match column, ignoring letter case and spaces
    let matchedRecordId: number | undefined
    const mk = intent.action === 'add' ? undefined : intent.matchColumn
    if (mk) {
      const r = intent.values[mk]
      if (r?.kind === 'value') matchedRecordId = existing.keys.get(mk)?.get(keyText(r.value))
    }
    // a row of "Update matching rows" only ever updates, matched or not (F25)
    const resolvedAction: 'add' | 'update' = matchedRecordId !== undefined || intent.action === 'update' ? 'update' : 'add'
    const matchCol = mk ? target.columns.find((c) => c.key === mk) : undefined
    if (mk && intent.action === 'update' && matchedRecordId === undefined) {
      const r = intent.values[mk]
      if (!r || r.kind === 'blank') ruleProblems.push({ columnId: mk, column: matchCol!.name, code: 'blank' })
      else if (r.kind === 'value') ruleProblems.push({ columnId: mk, column: matchCol!.name, value: shownOf(r.value), code: 'key_no_match', params: { table: target.tableName } })
    }

    for (const col of target.columns) {
      const r = intent.values[col.key]
      if (!r || r.kind === 'blank') {
        // in an update, a blank cell keeps the stored value
        if (col.required && resolvedAction === 'add' && !(intent.action === 'update' && col.key === mk)) ruleProblems.push({ columnId: col.key, column: col.name, code: 'blank' })
        continue
      }
      if (r.kind === 'misfit') {
        problems.push({ columnId: col.key, column: col.name, value: r.written, code: r.misfit.code, params: r.misfit.params })
        continue
      }
      values[col.key] = r.value
      if (col.unique) {
        const k = keyText(r.value)
        const firstRow = seen.get(col.key)!.get(k)
        const holder = existing.keys.get(col.key)?.get(k)
        if (firstRow !== undefined) ruleProblems.push({ columnId: col.key, column: col.name, value: shownOf(r.value), code: 'repeated_in_file', params: { row: firstRow } })
        else if (holder !== undefined && holder !== matchedRecordId) ruleProblems.push({ columnId: col.key, column: col.name, value: shownOf(r.value), code: 'already_exists' })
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
    if (problems.length) return { ref: intent.ref, index, rowNumber: intent.rowNumber, problems, values, kind: 'fix', resolvedAction, matchedRecordId }
    if (matchedRecordId === undefined) return { ref: intent.ref, index, rowNumber: intent.rowNumber, problems, values, kind: 'add', resolvedAction }
    // an update writes only what differs; a row that already holds the file's values is unchanged.
    // The match column matched ignoring letter case and spaces, so it keeps its stored spelling (F25)
    const stored = existing.matched.get(matchedRecordId) ?? {}
    const changed: Record<string, Stored> = {}
    for (const [k, v] of Object.entries(values)) {
      if (k === mk) continue
      const type = target.columns.find((c) => c.key === k)?.type
      if (!isStored(k) || !same(type, v, stored[k])) changed[k] = v
    }
    return {
      ref: intent.ref, index, rowNumber: intent.rowNumber, problems, matchedRecordId, resolvedAction,
      values: changed, previous: Object.fromEntries(Object.keys(changed).map((k) => [k, stored[k] ?? null])),
      kind: Object.keys(changed).length ? 'update' : 'unchanged',
    }
  })
}

const shownOf = (v: Stored) => (Array.isArray(v) ? v.join(', ') : String(v))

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
