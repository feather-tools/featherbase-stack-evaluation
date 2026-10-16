// Rows to fix (tables/rows-to-fix): rows that couldn't join a table wait here until fixed.
// saveIntoTable is the one save path into a table, for imports and fixes alike (design.md §2.7).
// A waiting row keeps a SourceCell per table column; every check re-reads all of them with its
// import's settled reading settings, so typed and file values are read by the same code.
import { and, asc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { normalise } from '../../shared/normalise'
import type { Right } from '../../shared/types'
import { problemsText, problemText, reasonText, valueProblemsFirst, whenText, type Problem, type ReasonCode } from '../../shared/wording'
import { rightsOn, storedDefaults, type Actor, type Rights } from '../access'
import { toActor } from '../access/plugin'
import { readColumn, shownText, type LinkIndex, type ReadingChoices, type ReadingDefaults, type SourceCell } from '../cells'
import { Decimal, fromExcel, parseNumberText } from '../cells/numbers'
import type { Executor, Tx } from '../db/client'
import { addedRecords, comments, importColumns, imports, rowsToFix, tableGrants, tables, user } from '../db/schema'
import { changeColumn, getDesign, inTableTransaction, type TableDesign } from '../designs'
import { Conflict, Forbidden, NotFound, Refused } from '../errors'
import { checkRows, linkIndexFor, saveRows, targetOf, type RowIntent, type SavedOutcome } from '../records'
import { writeWorkbook } from '../spreadsheet'

const BLANK: SourceCell = { kind: 'blank' }

/** What an import row carries so that, if it doesn't fit, it can wait with its cells. */
export type ImportRowRef = {
  /** the file's own cells, by file column position (1-based) */
  original: Record<number, SourceCell>
  /** a SourceCell per table column id, for re-reading later */
  current: Record<string, SourceCell>
}
/** A waiting row being saved by a fix. */
type FixRef = { rowToFixId: number; importId: number; current: Record<string, SourceCell>; version: number }

export type SaveResult = { added: number; updated: number; unchanged: number; held: number }

type WaitingRow = typeof rowsToFix.$inferSelect

/** Problems that depend on other rows, so another save can change them (Q12). */
const DEPENDS_ON_OTHERS = new Set<ReasonCode>(['repeated_in_file', 'already_exists', 'key_no_match', 'link_no_match', 'link_many'])

// ---- the one save path ----

export async function saveIntoTable(
  tx: Tx, design: TableDesign, intents: RowIntent<ImportRowRef>[], actorId: string,
  meta: { importId: number; onBatch?: (done: number) => Promise<void> },
): Promise<SaveResult> {
  const outcomes = await saveRows(tx, design, intents, actorId, { importId: meta.importId, onBatch: meta.onBatch })
  const added = outcomes.filter((o) => o.kind === 'add' && o.recordId !== undefined)
  for (let i = 0; i < added.length; i += 5000)
    await tx.insert(addedRecords).values(added.slice(i, i + 5000).map((o) => ({ importId: meta.importId, tableId: design.id, recordId: o.recordId! })))
  const misfits = outcomes.filter((o) => o.kind === 'fix')
  for (let i = 0; i < misfits.length; i += 2000)
    await tx.insert(rowsToFix).values(misfits.slice(i, i + 2000).map((o) => ({
      tableId: design.id, importId: meta.importId, rowNumber: o.rowNumber,
      originalCells: o.ref.original, currentCells: o.ref.current,
      action: intents[o.index].action, resolvedAction: o.resolvedAction, matchedRecord: o.matchedRecordId ?? null,
      problems: o.problems, status: 'open', updatedBy: actorId,
    })))
  // the import's own rows arrive with their reasons ("is also in row 3"); other waiting rows are re-checked
  await recheckAffected(tx, design, outcomes, new Set(), actorId, meta.importId)
  return {
    added: added.length, held: misfits.length,
    updated: outcomes.filter((o) => o.kind === 'update').length,
    unchanged: outcomes.filter((o) => o.kind === 'unchanged').length,
  }
}

/**
 * The one way a waiting row changes once it exists: a new version, and who made it, so a stale save
 * names whoever got in the way (F36). Edits, group fixes, re-checks, assignments, discards and undo
 * all come through here.
 */
export async function changeWaitingRows(tx: Executor, where: SQL | undefined, set: Partial<typeof rowsToFix.$inferInsert>, by: string) {
  return tx.update(rowsToFix).set({ ...set, updatedBy: by, version: sql`${rowsToFix.version} + 1` }).where(where).returning({ id: rowsToFix.id })
}

/** Save waiting rows that are being fixed; the ones that still don't fit stay open with fresh problems. */
async function saveWaiting(
  tx: Tx, design: TableDesign, rows: WaitingRow[], actorId: string, edits: Map<number, { cells?: Record<string, SourceCell>; note?: string }>,
  rights?: Rights,
) {
  const fresh = rows.map((r) => ({ ...r, currentCells: { ...(r.currentCells as Record<string, SourceCell>), ...(edits.get(r.id)?.cells ?? {}) } }))
  let intents = await intentsFor(tx, design, fresh)
  // the same save as an import's, row by row: each waiting row carries its import into its history
  intents.forEach((it) => { it.note = edits.get(it.ref.rowToFixId)?.note; it.importId = it.ref.importId })
  // a row that fits is saved only by someone with the right for its action: adding, or editing.
  // Without it, the edit is kept and the row stays open, fitting ("Editing isn't enough to add")
  let held: { o: SavedOutcome<FixRef>; row: (typeof fresh)[number] }[] = []
  if (rights) {
    const checked = await checkRows(tx, targetOf(design), intents)
    const blocked = new Set(checked.filter((o) => o.kind !== 'fix' && !rights[rightFor(o.resolvedAction)]).map((o) => o.index))
    held = checked.filter((o) => blocked.has(o.index)).map((o) => ({ o: { ...o, problems: [] }, row: fresh[o.index] }))
    intents = intents.filter((_, i) => !blocked.has(i))
  }
  const kept = fresh.filter((r) => !held.some((h) => h.row.id === r.id))
  const outcomes = await saveRows(tx, design, intents, actorId, {})
  for (const { o, row } of held)
    await changeWaitingRows(tx, eq(rowsToFix.id, row.id), {
      currentCells: row.currentCells, problems: [], resolvedAction: o.resolvedAction, matchedRecord: o.matchedRecordId ?? null,
    }, actorId)
  for (const o of outcomes) {
    const row = kept[o.index]
    if (o.kind === 'fix') {
      await changeWaitingRows(tx, eq(rowsToFix.id, row.id), {
        currentCells: row.currentCells, problems: o.problems, resolvedAction: o.resolvedAction, matchedRecord: o.matchedRecordId ?? null,
      }, actorId)
    } else {
      await changeWaitingRows(tx, eq(rowsToFix.id, row.id), {
        currentCells: row.currentCells, problems: [], status: o.kind === 'add' ? 'added' : 'updated', recordId: o.recordId ?? o.matchedRecordId ?? null,
      }, actorId)
      // a row later added from an import's Rows to fix is that import's too, so undo removes it
      if (o.kind === 'add') await tx.insert(addedRecords).values({ importId: row.importId, tableId: design.id, recordId: o.recordId! })
    }
  }
  await recheckAffected(tx, design, outcomes, new Set(rows.map((r) => r.id)), actorId)
  return outcomes
}

/**
 * After a save, re-check the open waiting rows whose problems depend on other rows and that hold
 * a key or unique value the save just stored (Q12). They are re-checked, not saved (Q11).
 */
async function recheckAffected(tx: Tx, design: TableDesign, saved: SavedOutcome<unknown>[], except: Set<number>, by: string, exceptImportId?: number) {
  const unique = design.columns.filter((c) => c.unique).map((c) => String(c.id))
  if (!unique.length) return
  const stored = new Map(unique.map((k) => [k, new Set<string>()]))
  for (const o of saved) if (o.kind === 'add' || o.kind === 'update') for (const k of unique) {
    const v = o.values[k]
    if (v !== undefined) stored.get(k)!.add(normalise(Array.isArray(v) ? v.join(',') : String(v)))
  }
  if (![...stored.values()].some((s) => s.size)) return
  const open = await tx.select().from(rowsToFix).where(and(eq(rowsToFix.tableId, design.id), eq(rowsToFix.status, 'open')))
  const affected = open.filter((r) => !except.has(r.id) && r.importId !== exceptImportId &&
    (r.problems as Problem[]).some((p) => DEPENDS_ON_OTHERS.has(p.code)) &&
    unique.some((k) => {
      const cell = (r.currentCells as Record<string, SourceCell>)[k]
      return cell && stored.get(k)!.has(normalise(shownText(cell)))
    }))
  if (!affected.length) return
  const intents = await intentsFor(tx, design, affected)
  const outcomes = await checkRows(tx, targetOf(design), intents)
  for (const o of outcomes)
    await changeWaitingRows(tx, eq(rowsToFix.id, affected[o.index].id), {
      problems: o.problems, resolvedAction: o.resolvedAction, matchedRecord: o.matchedRecordId ?? null,
    }, by)
}

/** Re-read waiting rows' cells with each row's import settings and the table's current design. */
async function intentsFor(db: Executor, design: TableDesign, rows: (WaitingRow & { currentCells: unknown })[]): Promise<RowIntent<FixRef>[]> {
  const byImport = new Map<number, typeof rows>()
  for (const r of rows) byImport.set(r.importId, [...(byImport.get(r.importId) ?? []), r])
  const intents = new Map<number, RowIntent<FixRef>>()
  for (const [importId, group] of byImport) {
    const rules = await readingRules(db, importId)
    const [imp] = await db.select({ defaults: imports.readingDefaults, matchColumnId: imports.matchColumnId }).from(imports).where(eq(imports.id, importId))
    const defaults: ReadingDefaults = storedDefaults(imp?.defaults)
    const values = group.map(() => ({}) as RowIntent['values'])
    for (const col of design.columns) {
      const cells = group.map((r) => (r.currentCells as Record<string, SourceCell>)[String(col.id)] ?? BLANK)
      let links: Record<number, LinkIndex> | undefined
      if (col.type === 'link' && col.settings.linkTableId)
        links = { [col.settings.linkTableId]: await linkIndexFor(db, await getDesign(db, col.settings.linkTableId), cells.map(shownText)) }
      const read = readColumn(cells, { type: col.type, isNew: false, settings: col.settings, reading: rules.get(col.id) ?? {} }, { defaults, links })
      read.values.forEach((v, i) => (values[i][String(col.id)] = v))
    }
    group.forEach((r, i) => intents.set(r.id, {
      ref: { rowToFixId: r.id, importId, current: r.currentCells as Record<string, SourceCell>, version: r.version },
      rowNumber: r.rowNumber, action: r.action as RowIntent['action'], values: values[i],
      // a corrected key is matched again, on the import's match column
      ...(imp?.matchColumnId ? { matchColumn: String(imp.matchColumnId) } : {}),
    }))
  }
  return rows.map((r) => intents.get(r.id)!)
}

/** The reading settings the import settled for each table column (time zone, date order, …). */
async function readingRules(db: Executor, importId: number): Promise<Map<number, ReadingChoices>> {
  const cols = await db.select().from(importColumns).where(eq(importColumns.importId, importId))
  return new Map(cols.filter((c) => c.columnId !== null).map((c) => [c.columnId!, ((c.rule as { reading?: ReadingChoices }).reading ?? {})]))
}

// ---- the list ----

export type RowsFilter = { importId?: number; problem?: string; status?: 'open' | 'discarded' | 'added' | 'updated'; assignee?: string }

const rightFor = (action: string): Right => (action === 'update' ? 'edit' : 'add')

export async function openCount(db: Executor, tableId: number): Promise<number> {
  const [{ n }] = await db.select({ n: sql<string>`count(*)` }).from(rowsToFix).where(and(eq(rowsToFix.tableId, tableId), eq(rowsToFix.status, 'open')))
  return Number(n)
}

export async function listRows(db: Executor, design: TableDesign, rights: Rights, filter: RowsFilter, timeZone = 'UTC') {
  const status = filter.status ?? 'open'
  const all = await db.select({ row: rowsToFix, fileName: imports.fileName, assignee: user.name }).from(rowsToFix)
    .innerJoin(imports, eq(imports.id, rowsToFix.importId))
    .leftJoin(user, eq(user.id, rowsToFix.assignedTo))
    .where(and(eq(rowsToFix.tableId, design.id), eq(rowsToFix.status, status)))
    .orderBy(asc(rowsToFix.importId), asc(rowsToFix.rowNumber))
  const positions = await filePositions(db, [...new Set(all.map((a) => a.row.importId))])
  const label = (p: Problem) => reasonText(p.code, p.params)
  const problemsOf = (r: WaitingRow) => r.problems as Problem[]
  const shown = all.filter(({ row }) =>
    (filter.importId === undefined || row.importId === filter.importId) &&
    (filter.problem === undefined || problemsOf(row).some((p) => label(p) === filter.problem)) &&
    (filter.assignee === undefined || row.assignedTo === filter.assignee))

  const imports_ = new Map(all.map((a) => [a.row.importId, a.fileName]))
  // value problems before the table's rules, as on each row
  const problemCounts = new Map<string, number>()
  const ordered = [...all].flatMap(({ row }) => problemsOf(row)).sort(valueProblemsFirst)
  for (const l of ordered.map(label)) problemCounts.set(l, 0)
  for (const { row } of all) for (const l of new Set(problemsOf(row).map(label))) problemCounts.set(l, (problemCounts.get(l) ?? 0) + 1)

  const talk = await commentsFor(db, shown.map((s) => s.row.id), timeZone)
  return {
    columns: design.columns.map((c) => ({ id: c.id, name: c.name, type: c.type })),
    rows: shown.map(({ row, fileName, assignee }) => ({ ...rowView(row, fileName, design, positions.get(row.importId) ?? new Map(), rights), assignee, comments: talk.get(row.id) ?? [] })),
    imports: [...imports_].map(([id, fileName]) => ({ id, fileName })),
    problems: [...problemCounts].map(([label, count]) => ({ label, count })),
    fixes: status === 'open' ? fixesFor(design, shown.map((s) => s.row), rights) : [],
  }
}

export type RowView = ReturnType<typeof rowView>

function rowView(row: WaitingRow, fileName: string, design: TableDesign, positionOf: Map<number, number>, rights: Rights) {
  const problems = row.problems as Problem[]
  const current = row.currentCells as Record<string, SourceCell>
  const original = row.originalCells as Record<number, SourceCell>
  const cells: Record<string, { shown: string; original?: string; problem?: string }> = {}
  for (const c of design.columns) {
    const key = String(c.id)
    const now = current[key] ?? BLANK
    const pos = positionOf.get(c.id)
    const was = pos !== undefined ? original[pos] ?? BLANK : undefined
    const problem = problems.filter((p) => String(p.columnId) === key).map(problemText).join('; ')
    cells[key] = {
      shown: shownText(now),
      ...(was !== undefined && JSON.stringify(was) !== JSON.stringify(now) ? { original: shownText(was) } : {}),
      ...(problem ? { problem } : {}),
    }
  }
  return {
    id: row.id, rowNumber: row.rowNumber, importId: row.importId, fileName, version: row.version,
    action: row.resolvedAction as 'add' | 'update', status: row.status as 'open' | 'added' | 'updated' | 'discarded',
    problems: problems.map(problemText), problemText: problemsText(problems),
    fitsNow: row.status === 'open' && problems.length === 0,
    // anyone who can add or edit records edits a waiting row; saving it needs the right for its action
    canFix: row.status === 'open' && (rights.add || rights.edit),
    canSave: row.status === 'open' && rights[rightFor(row.resolvedAction)],
    discardedReason: row.discardedReason, recordId: row.recordId, assignedTo: row.assignedTo, cells,
  }
}

/** Each import's file column position for each table column it filled. */
async function filePositions(db: Executor, importIds: number[]) {
  const out = new Map<number, Map<number, number>>()
  if (!importIds.length) return out
  const cols = await db.select().from(importColumns).where(inArray(importColumns.importId, importIds))
  for (const c of cols) if (c.columnId !== null) {
    const m = out.get(c.importId) ?? new Map<number, number>()
    m.set(c.columnId, c.position)
    out.set(c.importId, m)
  }
  return out
}

// ---- group fixes ----

export type Fix = { kind: 'round' | 'add-option' | 'fill' | 'long-text'; columnId: number; code: ReasonCode; value?: string; useDefault?: boolean }

const FIX_FOR: Partial<Record<ReasonCode, Fix['kind']>> = {
  has_decimals: 'round', too_many_decimals: 'round', not_an_option: 'add-option', blank: 'fill', too_long: 'long-text',
}
const CHANGES_COLUMN = new Set<Fix['kind']>(['add-option', 'long-text'])

/** The fixes the shown rows' problems have, each with its label; column changes need the right to change columns. */
function fixesFor(design: TableDesign, rows: WaitingRow[], rights: Rights) {
  const out = new Map<string, Fix & { label: string; column: string; count: number }>()
  for (const r of rows) for (const p of r.problems as Problem[]) {
    const kind = FIX_FOR[p.code]
    const col = design.columns.find((c) => String(c.id) === String(p.columnId))
    if (!kind || !col) continue
    if (CHANGES_COLUMN.has(kind) ? !rights.change_columns : !(rights.add || rights.edit)) continue
    if (kind === 'long-text' && col.type !== 'text') continue
    const value = kind === 'add-option' ? (p.value ?? '').trim() : undefined
    const key = `${kind}|${col.id}|${p.code}|${value?.toLowerCase() ?? ''}`
    const f = out.get(key) ?? { kind, columnId: col.id, code: p.code, ...(value !== undefined ? { value } : {}), column: col.name, count: 0, label: '' }
    f.count++
    out.set(key, f)
  }
  return [...out.values()].flatMap((f) => {
    const label = f.kind === 'round' ? `Round all ${f.count}` : f.kind === 'add-option' ? `Add ${f.value} as an option`
      : f.kind === 'fill' ? 'Fill all with…' : `Make ${f.column} Long text`
    const col = design.columns.find((c) => c.id === f.columnId)
    const fallback = f.kind === 'fill' && col?.defaultValue !== null && col?.defaultValue !== undefined ? String(col.defaultValue) : undefined
    // "Fill all with…" the column's default or a value I type
    return [{ ...f, label }, ...(fallback !== undefined ? [{ ...f, useDefault: true, label: `Fill all with the default (${fallback})` }] : [])]
  })
}

export async function applyFix(db: Executor & { transaction: Tx['transaction'] }, tableId: number, rights: Rights, fix: Fix, rowIds: number[] | undefined, actorId: string) {
  if (CHANGES_COLUMN.has(fix.kind) && !rights.change_columns) throw new Forbidden()
  return inTableTransaction(db, tableId, async (tx) => {
    let design = await getDesign(tx, tableId)
    const col = design.columns.find((c) => c.id === fix.columnId)
    if (!col) throw new NotFound()
    const open = await tx.select().from(rowsToFix).where(and(eq(rowsToFix.tableId, tableId), eq(rowsToFix.status, 'open')))
    const targets = open.filter((r) => (!rowIds || rowIds.includes(r.id)) && rights[rightFor(r.resolvedAction)] &&
      (r.problems as Problem[]).some((p) => String(p.columnId) === String(col.id) && p.code === fix.code &&
        (fix.kind !== 'add-option' || (p.value ?? '').trim().toLowerCase() === (fix.value ?? '').toLowerCase())))
    const edits = new Map<number, { cells?: Record<string, SourceCell>; note?: string }>()
    if (fix.kind === 'add-option') await changeColumn(tx, tableId, col.id, { addOption: fix.value! })
    if (fix.kind === 'long-text') await changeColumn(tx, tableId, col.id, { type: 'long_text' })
    if (fix.kind === 'fill') {
      const value = fix.useDefault ? (col.defaultValue === null || col.defaultValue === undefined ? undefined : String(col.defaultValue)) : fix.value
      if (!value?.trim()) throw new Refused(fix.useDefault ? `${col.name} has no default.` : 'Type the value to fill in.')
      for (const r of targets) edits.set(r.id, { cells: { [col.id]: { kind: 'text', text: value } } })
    }
    if (fix.kind === 'round') {
      const places = col.type === 'whole_number' ? 0 : col.settings.decimals ?? 2
      for (const r of targets) {
        const cell = (r.currentCells as Record<string, SourceCell>)[String(col.id)] ?? BLANK
        const d = cell.kind === 'number' ? fromExcel(cell.value) : cell.kind === 'text' ? parseNumberText(cell.text, { currency: true })?.value : undefined
        if (!d) continue
        edits.set(r.id, { cells: { [col.id]: { kind: 'text', text: d.toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places) } }, note: `${col.name} rounded from ${shownText(cell)}` })
      }
    }
    design = await getDesign(tx, tableId)
    const outcomes = await saveWaiting(tx, design, targets, actorId, edits)
    const saved = outcomes.filter((o) => o.kind !== 'fix').length
    // rows still waiting with this problem, selected or not
    const after = await tx.select().from(rowsToFix).where(and(eq(rowsToFix.tableId, tableId), eq(rowsToFix.status, 'open')))
    const stillOpen = after.filter((r) => (r.problems as Problem[]).some((p) => String(p.columnId) === String(col.id) && p.code === fix.code)).length
    return { saved, stillOpen }
  })
}

// ---- one row ----

export async function editRow(db: Executor & { transaction: Tx['transaction'] }, tableId: number, rights: Rights, rowId: number, input: { cells: Record<string, string>; version: number }, actorId: string) {
  return inTableTransaction(db, tableId, async (tx) => {
    const design = await getDesign(tx, tableId)
    const [row] = await tx.select().from(rowsToFix).where(and(eq(rowsToFix.id, rowId), eq(rowsToFix.tableId, tableId)))
    if (!row) throw new NotFound()
    if (!(rights.add || rights.edit)) throw new Forbidden()
    if (row.version !== input.version || row.status !== 'open') {
      const [by] = row.updatedBy ? await tx.select({ name: user.name }).from(user).where(eq(user.id, row.updatedBy)) : []
      throw new Conflict(`${by?.name ?? 'Someone else'} changed this row while you were editing it. Your change wasn't saved.`)
    }
    const cells: Record<string, SourceCell> = {}
    for (const [k, text] of Object.entries(input.cells)) {
      if (!design.columns.some((c) => String(c.id) === k)) throw new Refused('No such column.')
      cells[k] = text === '' ? BLANK : { kind: 'text', text }
    }
    await saveWaiting(tx, design, [row], actorId, new Map([[row.id, { cells }]]), rights)
    const [after] = await tx.select({ row: rowsToFix, fileName: imports.fileName }).from(rowsToFix).innerJoin(imports, eq(imports.id, rowsToFix.importId)).where(eq(rowsToFix.id, rowId))
    return { row: rowView(after.row, after.fileName, design, (await filePositions(tx, [row.importId])).get(row.importId) ?? new Map(), rights) }
  })
}

export async function discard(db: Executor & { transaction: Tx['transaction'] }, tableId: number, rights: Rights, rowIds: number[], reason: string, actorId: string) {
  if (!(rights.add || rights.edit)) throw new Forbidden()
  if (!reason.trim()) throw new Refused('Say why the row is discarded.')
  return inTableTransaction(db, tableId, async (tx) => {
    const res = await changeWaitingRows(tx, and(eq(rowsToFix.tableId, tableId), eq(rowsToFix.status, 'open'), inArray(rowsToFix.id, rowIds)),
      { status: 'discarded', discardedReason: reason.trim() }, actorId)
    return { discarded: res.length }
  })
}

// ---- assign and discuss ----

/** People who can fix the table's rows: its owner, people who can add or edit records, and admins. */
export async function assignees(db: Executor, design: TableDesign) {
  const res = await db.execute<{ id: string; name: string }>(sql`select distinct u.id, u.name from ${user} u
    where u.role = 'admin' or u.id = ${design.ownerId}
      or exists (select 1 from ${tableGrants} g where g.table_id = ${design.id} and g.user_id = u.id and g.rights && array['add', 'edit']::text[])
    order by u.name`)
  return res.rows
}

/** Assign waiting rows, only to someone who can fix them (Assign and discuss; Q3). */
export async function assign(db: Executor & { transaction: Tx['transaction'] }, design: TableDesign, rights: Rights, rowIds: number[], userId: string | null, actorId: string) {
  if (!(rights.add || rights.edit)) throw new Forbidden()
  if (userId !== null) {
    const [u] = await db.select().from(user).where(eq(user.id, userId))
    if (!u) throw new NotFound()
    const theirs = await rightsOn(db, toActor(u), design.id)
    if (!(theirs.add || theirs.edit)) throw new Refused(`${u.name} can't fix rows in ${design.name}.`)
    // they must hold every right these rows need to be saved (V11): adding, editing, or both
    const needs = new Set((await db.select({ action: rowsToFix.resolvedAction }).from(rowsToFix)
      .where(and(eq(rowsToFix.tableId, design.id), eq(rowsToFix.status, 'open'), inArray(rowsToFix.id, rowIds)))).map((r) => rightFor(r.action)))
    if (needs.has('add') && !theirs.add) throw new Refused(`${u.name} can't add rows to ${design.name}, and these rows are to be added.`)
    if (needs.has('edit') && !theirs.edit) throw new Refused(`${u.name} can't edit rows in ${design.name}, and these rows are to be updated.`)
  }
  const res = await changeWaitingRows(db, and(eq(rowsToFix.tableId, design.id), eq(rowsToFix.status, 'open'), inArray(rowsToFix.id, rowIds)),
    { assignedTo: userId }, actorId)
  return { assigned: res.length }
}

/** Anyone who can view the table can comment on a waiting row. */
export async function comment(db: Executor, tableId: number, rowId: number, body: string, actorId: string) {
  const [row] = await db.select({ id: rowsToFix.id }).from(rowsToFix).where(and(eq(rowsToFix.id, rowId), eq(rowsToFix.tableId, tableId)))
  if (!row) throw new NotFound()
  if (!body.trim()) throw new Refused('Write a comment first.')
  await db.insert(comments).values({ tableId, rowToFixId: rowId, body: body.trim(), by: actorId })
  return { commented: true }
}

async function commentsFor(db: Executor, rowIds: number[], timeZone: string) {
  const out = new Map<number, { by: string; at: string; atText: string; body: string }[]>()
  if (!rowIds.length) return out
  const res = await db.select({ rowId: comments.rowToFixId, body: comments.body, at: comments.at, by: user.name }).from(comments)
    .innerJoin(user, eq(user.id, comments.by)).where(inArray(comments.rowToFixId, rowIds)).orderBy(asc(comments.at))
  for (const c of res) out.set(c.rowId!, [...(out.get(c.rowId!) ?? []), { by: c.by, body: c.body, at: c.at.toISOString(), atText: whenText(c.at, timeZone) }])
  return out
}

/** "Assigned to me": my open waiting rows, by table, where I can still fix them. */
export async function assignedToMe(db: Executor, actor: Actor) {
  const mine = await db.select({ row: rowsToFix, tableName: tables.name }).from(rowsToFix).innerJoin(tables, eq(tables.id, rowsToFix.tableId))
    .where(and(eq(rowsToFix.assignedTo, actor.id), eq(rowsToFix.status, 'open'), isNull(tables.trashedAt))).orderBy(asc(rowsToFix.tableId), asc(rowsToFix.rowNumber))
  const byTable = new Map<number, { tableId: number; tableName: string; rows: { id: number; rowNumber: number; problemText: string }[] }>()
  for (const { row, tableName } of mine) {
    const r = await rightsOn(db, actor, row.tableId)
    if (!(r.add || r.edit)) continue
    const t = byTable.get(row.tableId) ?? { tableId: row.tableId, tableName, rows: [] }
    t.rows.push({ id: row.id, rowNumber: row.rowNumber, problemText: problemsText(row.problems as Problem[]) })
    byTable.set(row.tableId, t)
  }
  return [...byTable.values()]
}

// ---- export ----

/** The rows I see, as .xlsx with each row's current values (Export the list). */
export async function exportList(db: Executor, design: TableDesign, rights: Rights, filter: RowsFilter) {
  const view = await listRows(db, design, rights, filter)
  let rows: (string | number)[][]
  if (filter.importId !== undefined) {
    // one import: Row, Reason, then that file's own columns in order
    const cols = (await db.select().from(importColumns).where(eq(importColumns.importId, filter.importId))).sort((a, b) => a.position - b.position)
    const ids = view.rows.map((r) => r.id)
    const originals = new Map(ids.length ? (await db.select().from(rowsToFix).where(inArray(rowsToFix.id, ids))).map((r) => [r.id, r.originalCells as Record<number, SourceCell>]) : [])
    rows = [['Row', 'Reason', ...cols.map((c) => c.header)], ...view.rows.map((r) => [
      r.rowNumber, r.problemText,
      ...cols.map((c) => (c.columnId !== null ? r.cells[String(c.columnId)]?.shown ?? '' : shownText(originals.get(r.id)?.[c.position] ?? BLANK))),
    ])]
  } else {
    // several imports: Row, File, Reason, then the table's columns in table order
    rows = [['Row', 'File', 'Reason', ...design.columns.map((c) => c.name)], ...view.rows.map((r) => [
      r.rowNumber, r.fileName, r.problemText, ...design.columns.map((c) => r.cells[String(c.id)]?.shown ?? ''),
    ])]
  }
  return { name: `${design.name} - rows to fix.xlsx`, bytes: writeWorkbook([{ name: 'Rows to fix', rows }], 'xlsx') }
}
