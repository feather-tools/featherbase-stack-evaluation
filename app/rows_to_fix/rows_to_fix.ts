/**
 * RowsToFix (design.md §2.6): rows that couldn't join a table wait here until
 * people fix them. Every fix goes through one path, `retry`: the row is read
 * with its import's choices (Q6), checked by RecordStore, and saved like any
 * other row once it fits, each row in its own transaction.
 */
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import * as XLSX from 'xlsx'
import type { Actor } from '#access/actor'
import DataTable from '#models/data_table'
import RowToFix from '#models/row_to_fix'
import User from '#models/user'
import TablePolicy from '#policies/table_policy'
import { tableRights } from '#access/rights'
import RowToFixPolicy from '#policies/row_to_fix_policy'
import { RecordStore, type RowOutcome, type RowWrite } from '#records/record_store'
import { loadLinkIndexes } from '#records/link_index'
import { TableCatalog } from '#tables/table_catalog'
import { lockTable } from '#tables/table_lock'
import { TableBusy } from '#tables/exceptions'
import type { TableShape } from '#tables/types'
import { decideReading, readCell, shownText } from '#values/main'
import type { LinkIndex, ReadingOverrides } from '#values/types'
import { Decimal } from '#shared/decimal'
import { normalizeKey } from '#shared/keys'
import { describeProblems, reasonText } from '#shared/messages'
import type { PersonSettings, Problem, Reason, SourceCell } from '#shared/types'
import type {
  GroupFixOffer,
  RowsToFixFilters,
  RowsToFixPage,
  RowToFixView,
} from '#shared/rows_to_fix'
import type { SheetRow } from '#imports/workbook'
import { FixNotPossible, StaleRowToFix, WaitingRowClosed } from './exceptions.js'

type Waiting = Extract<RowOutcome, { result: 'problems' }>
export type GroupFix =
  | { kind: 'round'; columnId: number }
  | { kind: 'add_option'; columnId: number; value: string }
  | { kind: 'fill'; columnId: number; value: string }
  | { kind: 'make_long_text'; columnId: number }

const blank: SourceCell = { kind: 'blank' }

/** The most common spelling; the first seen on a tie. */
function mostCommon(values: string[]): string {
  const counts = new Map<string, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0]
}

/** How each waiting row's cells are read: its import's choices per column (Q6). */
type ReadContext = {
  shape: TableShape
  links: Map<number, LinkIndex>
  overrides: Map<string, ReadingOverrides>
  people: Map<number, PersonSettings>
  fileNames: Map<number, string>
  /** How each import's rows go in: its mode, and the column it matches on. */
  writes: Map<number, { action: RowWrite['action']; matchOn?: string }>
}

const ACTION_OF: Record<string, RowWrite['action']> = {
  add: 'add',
  update: 'update',
  update_and_add: 'add-or-update',
}

async function readContext(
  table: DataTable,
  importIds: number[],
  client?: TransactionClientContract
) {
  const shape = await TableCatalog.shape(table, client)
  const ids = [...new Set(importIds)]
  const q = client ?? db
  const imports = ids.length ? await q.from('imports').whereIn('id', ids) : []
  const columns = ids.length
    ? await q.from('import_columns').whereIn('import_id', ids).whereNotNull('column_id')
    : []
  const overrides = new Map<string, ReadingOverrides>()
  for (const c of columns) {
    overrides.set(`${c.import_id}:${c.column_id}`, {
      dateOrder: c.date_order ?? undefined,
      timeZone: c.time_zone ?? undefined,
      phoneCountry: c.phone_country ?? undefined,
      percentReading: c.percent_reading ?? undefined,
      keepAsWritten: c.kept_as_written ?? undefined,
    })
  }
  const linked = shape.columns
    .filter((c) => c.type === 'link' && c.linkTableId)
    .map((c) => c.linkTableId!)
  return {
    shape,
    links: await loadLinkIndexes(linked, client),
    overrides,
    people: new Map(imports.map((i) => [i.id, i.person_settings as PersonSettings])),
    fileNames: new Map(imports.map((i) => [i.id, i.file_name as string])),
    writes: new Map(
      imports.map((i) => [
        i.id,
        {
          action: ACTION_OF[i.mode] ?? 'add',
          ...(i.match_column_id ? { matchOn: `c${i.match_column_id}` } : {}),
        },
      ])
    ),
  } satisfies ReadContext
}

/**
 * The row as a write: each current cell read into its table column, with
 * its import's mode, so an update is matched again on the import's match
 * column whenever it is checked.
 */
function writeFor(row: RowToFix, ctx: ReadContext): RowWrite {
  const me = ctx.people.get(row.importId) ?? { timeZone: 'UTC', dateOrder: 'dmy', country: 'IN' }
  const cells = new Map(
    ctx.shape.columns.map((column) => {
      const cell = row.currentCells[String(column.id)] ?? blank
      const reading = decideReading(
        [cell],
        column,
        me,
        ctx.overrides.get(`${row.importId}:${column.id}`) ?? {}
      )
      const links = column.linkTableId ? ctx.links.get(column.linkTableId) : undefined
      return [column.ref, readCell(cell, column, reading, links)]
    })
  )
  const how = ctx.writes.get(row.importId) ?? { action: row.action }
  return { ref: row.rowNumber, ...how, cells }
}

/**
 * "is also in row <n>": a key or unique value an earlier open row of the
 * same import still holds. A value the table already has is RecordStore's
 * "already exists", which wins.
 */
function repeatsOfOpenRows(
  row: RowToFix,
  write: RowWrite,
  ctx: ReadContext,
  open: RowToFix[]
): Problem[] {
  const problems: Problem[] = []
  for (const column of ctx.shape.columns) {
    if (!(column.unique || column.ref === ctx.shape.keyRef)) continue
    const read = write.cells.get(column.ref)
    const key = read?.fits ? normalizeKey(read.value, column.type) : null
    if (key === null) continue
    const earlier = open
      .filter((o) => o.importId === row.importId && o.rowNumber < row.rowNumber && o.id !== row.id)
      .find((o) => {
        const other = writeFor(o, ctx).cells.get(column.ref)
        return other?.fits && normalizeKey(other.value, column.type) === key
      })
    if (earlier) {
      problems.push({
        column: column.name,
        columnId: column.id,
        value: String(read!.fits ? read!.value : ''),
        reason: { code: 'repeated_in_file', params: { row: earlier.rowNumber } },
      })
    }
  }
  return problems
}

async function decideRow(
  row: RowToFix,
  ctx: ReadContext,
  open: RowToFix[],
  client?: TransactionClientContract
) {
  const write = writeFor(row, ctx)
  const [outcome] = await RecordStore.for(ctx.shape, client).check([write])
  const tableProblems = outcome.result === 'problems' ? outcome.problems : []
  const exists = new Set(
    tableProblems.filter((p) => p.reason.code === 'already_exists').map((p) => p.columnId)
  )
  const repeats = repeatsOfOpenRows(row, write, ctx, open).filter((p) => !exists.has(p.columnId))
  const problems = [...tableProblems, ...repeats]
  // What the row does once it fits, and the record it matched, as of this check.
  const action: 'add' | 'update' =
    outcome.result === 'problems' ? outcome.action : outcome.result === 'added' ? 'add' : 'update'
  const matchedRecordId =
    outcome.result === 'problems'
      ? (outcome.matchedRecordId ?? null)
      : outcome.result === 'added'
        ? null
        : outcome.recordId
  return { write, problems, action, matchedRecordId }
}

function view(row: RowToFix, ctx: ReadContext): RowToFixView {
  const cells: Record<string, string> = {}
  const original: Record<string, string> = {}
  const imp = ctx.fileNames.get(row.importId) ?? ''
  for (const column of ctx.shape.columns) {
    const id = String(column.id)
    const current = row.currentCells[id] ?? blank
    cells[id] = shownText(current) ?? ''
    const fromFile = fileOriginal(row, column.id!)
    if (fromFile !== undefined && fromFile !== cells[id]) original[id] = fromFile
  }
  return {
    id: row.id,
    version: row.version,
    rowNumber: row.rowNumber,
    importId: row.importId,
    fileName: imp,
    action: row.action,
    status: row.status,
    cells,
    original,
    problemColumns:
      row.status === 'open' ? row.problems.map((p) => p.columnId!).filter(Boolean) : [],
    problems: row.status === 'open' ? describeProblems(row.problems) : '',
    discardedReason: row.discardedReason,
    fitsNow: row.status === 'open' && row.problems.length === 0,
    canSave: row.$extras.canSave ?? false,
    assignedTo: row.$extras.assignee ?? null,
    comments: row.$extras.comments ?? [],
  }
}

/** Who each row is assigned to, and its comments, for showing it. */
async function attachPeople(rows: RowToFix[], client?: TransactionClientContract) {
  if (!rows.length) return
  const q = client ?? db
  const userIds = [...new Set(rows.map((r) => r.assignedTo).filter((id) => id !== null))]
  const users = userIds.length
    ? await q
        .from('users')
        .whereIn('id', userIds as number[])
        .select('id', 'full_name', 'email')
    : []
  const names = new Map(users.map((u) => [u.id, u.full_name ?? u.email]))
  const comments = await q
    .from('row_to_fix_comments')
    .join('users', 'users.id', 'row_to_fix_comments.user_id')
    .whereIn(
      'row_to_fix_id',
      rows.map((r) => r.id)
    )
    .orderBy('row_to_fix_comments.id')
    .select('row_to_fix_id', 'body', 'row_to_fix_comments.created_at', 'full_name', 'email')
  for (const row of rows) {
    row.$extras.assignee = row.assignedTo
      ? { id: row.assignedTo, name: names.get(row.assignedTo) ?? 'Someone' }
      : null
    row.$extras.comments = comments
      .filter((c) => Number(c.row_to_fix_id) === row.id)
      .map((c) => ({
        by: c.full_name ?? c.email,
        at: new Date(c.created_at).toISOString(),
        body: c.body,
      }))
  }
}

/**
 * People who can fix the table's rows, decided by the same rights as the
 * policies (tableRights): an add or edit right, or an admin. With `needs`,
 * only those holding every right those rows need: adding for rows to be
 * added, editing for updates (H9).
 */
async function fixersOf(table: DataTable, needs: { add?: boolean; edit?: boolean } = {}) {
  const candidates = await User.query()
    .where('is_admin', true)
    .orWhereIn('id', db.from('table_grants').where('table_id', table.id).select('user_id'))
    .orderBy('full_name')
  const fixers: { id: number; name: string }[] = []
  for (const user of candidates) {
    const rights = await tableRights(user, table.id)
    const can = (needs.add ? rights.add : true) && (needs.edit ? rights.edit : true)
    if (can && (rights.add || rights.edit)) fixers.push({ id: user.id, name: user.displayName })
  }
  return fixers
}

/** The rights the table's open rows need: adding for rows to be added, editing for updates. */
async function needsOfOpenRows(tableId: number) {
  const actions = await db
    .from('rows_to_fix')
    .where({ table_id: tableId, status: 'open' })
    .distinct('action')
  return {
    add: actions.some((a) => a.action === 'add'),
    edit: actions.some((a) => a.action === 'update'),
  }
}

/** The file's own value for a column, from the row's original cells. */
function fileOriginal(row: RowToFix, columnId: number): string | undefined {
  const position = row.$extras.positions?.[columnId]
  if (position === undefined) return undefined
  return shownText(row.originalCells[position - 1] ?? blank) ?? ''
}

async function attachPositions(rows: RowToFix[], client?: TransactionClientContract) {
  const ids = [...new Set(rows.map((r) => r.importId))]
  if (!ids.length) return
  const mapped = await (client ?? db)
    .from('import_columns')
    .whereIn('import_id', ids)
    .whereNotNull('column_id')
    .select('import_id', 'column_id', 'position')
  for (const row of rows) {
    row.$extras.positions = Object.fromEntries(
      mapped.filter((m) => m.import_id === row.importId).map((m) => [m.column_id, m.position])
    )
  }
}

export class RowsToFix {
  /**
   * Hold the rows that don't fit, inside the import's transaction, so an
   * interrupted import holds nothing. Each row keeps the file's cells as they
   * were (by position) and its current cells by table column id.
   */
  static async hold(
    trx: TransactionClientContract,
    input: {
      tableId: number
      importId: number
      outcomes: Waiting[]
      rows: Map<number, SheetRow>
      /** File position (1-based) → the table column it went into. */
      columnIds: Map<number, number>
    }
  ): Promise<number> {
    if (input.outcomes.length === 0) return 0
    const now = new Date()
    const records = input.outcomes.map((outcome) => {
      const row = input.rows.get(outcome.ref)!
      const original: SourceCell[] = row.cells.map((c) => c ?? blank)
      const current: Record<string, SourceCell> = {}
      for (const [position, columnId] of input.columnIds) {
        current[columnId] = row.cells[position - 1] ?? blank
      }
      return {
        table_id: input.tableId,
        import_id: input.importId,
        row_number: outcome.ref,
        original_cells: JSON.stringify(original),
        current_cells: JSON.stringify(current),
        action: outcome.action,
        matched_record: outcome.matchedRecordId ?? null,
        problems: JSON.stringify(outcome.problems),
        status: 'open',
        created_at: now,
        updated_at: now,
      }
    })
    for (let i = 0; i < records.length; i += 1000) {
      await trx
        .insertQuery()
        .table('rows_to_fix')
        .multiInsert(records.slice(i, i + 1000))
    }
    return records.length
  }

  /** The rows matching the filters, rechecked before they are shown [R4]. */
  static async list(
    actor: Actor,
    table: DataTable,
    filters: RowsToFixFilters,
    page = 1,
    perPage = 100
  ) {
    const status = filters.status ?? 'open'
    const query = RowToFix.query().where({ table_id: table.id, status })
    if (filters.importId) query.where('import_id', filters.importId)
    if (filters.assignee) {
      query.where('assigned_to', filters.assignee === 'me' ? actor.user.id : filters.assignee)
    }
    const reasons = await RowsToFix.reasonsOf(table.id)
    if (filters.problem) {
      const matching = reasons.filter((r) => reasonText(r) === filters.problem)
      query.whereRaw(
        `EXISTS (SELECT 1 FROM jsonb_array_elements(problems) p WHERE p->'reason' = ANY(?::jsonb[]))`,
        [matching.map((r) => JSON.stringify(r))]
      )
    }
    const [counted] = await query.clone().count('* as n')
    const total = Number(counted.$extras.n)
    const rows = await query
      .orderBy('import_id')
      .orderBy('row_number')
      .offset((page - 1) * perPage)
      .limit(perPage)
    const ctx = await readContext(
      table,
      rows.map((r) => r.importId)
    )
    await attachPositions(rows)
    await attachPeople(rows)

    if (status === 'open' && rows.length) {
      const open = await RowToFix.query()
        .where({ table_id: table.id, status: 'open' })
        .whereIn('import_id', [...new Set(rows.map((r) => r.importId))])
      for (const row of rows) {
        const { problems, action, matchedRecordId } = await decideRow(row, ctx, open)
        if (
          JSON.stringify(problems) !== JSON.stringify(row.problems) ||
          action !== row.action ||
          matchedRecordId !== (row.matchedRecord ?? null)
        ) {
          // Persist the recheck [R4]; idempotent, and it doesn't move the version.
          await db
            .from('rows_to_fix')
            .where({ id: row.id, version: row.version })
            .update({
              problems: JSON.stringify(problems),
              action,
              matched_record: matchedRecordId,
              updated_at: new Date(),
            })
          row.problems = problems
          row.action = action
          row.matchedRecord = matchedRecordId
        }
      }
    }

    const tablePolicy = actor.bouncer.with(TablePolicy)
    const mayAdd = await tablePolicy.allows('addRecords', table)
    const mayEdit = await tablePolicy.allows('editRecords', table)
    for (const row of rows) row.$extras.canSave = row.action === 'add' ? mayAdd : mayEdit
    const canChangeColumns = await tablePolicy.allows('changeColumns', table)
    const canFix =
      (await tablePolicy.allows('addRecords', table)) ||
      (await tablePolicy.allows('editRecords', table))
    const imports = await db
      .from('imports')
      .whereIn('id', db.from('rows_to_fix').where('table_id', table.id).select('import_id'))
      .orderBy('id')
      .select('id', 'file_name', 'created_at')
    // Read again after the recheck above, so a reason no row has any more isn't offered (H6).
    const stillWaiting = await RowsToFix.reasonsOf(table.id)
    const result: RowsToFixPage = {
      columns: ctx.shape.columns.map((c) => ({ id: c.id!, name: c.name, type: c.type })),
      rows: rows.map((r) => view(r, ctx)),
      total,
      filters: { ...filters, status },
      imports: imports.map((i) => ({
        id: i.id,
        fileName: i.file_name,
        createdAt: new Date(i.created_at).toISOString(),
      })),
      problems: [...new Set(stillWaiting.map(reasonText))],
      fixes: canFix ? await RowsToFix.offers(table, ctx.shape, canChangeColumns) : [],
      assignees: canFix ? await fixersOf(table, await needsOfOpenRows(table.id)) : [],
      can: {
        fix: canFix,
        changeColumns: canChangeColumns,
        assign: canFix,
        comment: await tablePolicy.allows('view', table),
      },
    }
    return result
  }

  /** Distinct reasons among the table's open rows (persisted). */
  private static async reasonsOf(tableId: number): Promise<Reason[]> {
    const found = await db.rawQuery(
      `SELECT DISTINCT p->'reason' AS reason FROM rows_to_fix, jsonb_array_elements(problems) p
       WHERE table_id = ? AND status = 'open'`,
      [tableId]
    )
    return found.rows.map((r: { reason: Reason }) => r.reason)
  }

  /** The group fixes offered, from the open rows' persisted problems ("Fix a group at once"). */
  private static async offers(table: DataTable, shape: TableShape, canChangeColumns: boolean) {
    const found = await db.rawQuery(
      `SELECT (p->>'columnId')::int AS column_id, p->'reason'->>'code' AS code,
              lower(p->>'value') AS value,
              array_agg(p->>'value' ORDER BY rows_to_fix.row_number) AS spellings,
              count(DISTINCT rows_to_fix.id)::int AS rows
       FROM rows_to_fix, jsonb_array_elements(problems) p
       WHERE table_id = ? AND status = 'open'
       GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`,
      [table.id]
    )
    const offers: GroupFixOffer[] = []
    const total = (columnId: number, codes: string[]) =>
      found.rows
        .filter((r: any) => r.column_id === columnId && codes.includes(r.code))
        .reduce((n: number, r: any) => n + r.rows, 0)
    for (const column of shape.columns) {
      const id = column.id!
      const rounding = total(id, ['has_decimals', 'too_many_decimals'])
      if (rounding)
        offers.push({ kind: 'round', columnId: id, label: `Round all ${rounding}`, rows: rounding })
      const blanks = total(id, ['blank'])
      if (blanks) {
        offers.push({
          kind: 'fill',
          columnId: id,
          label: 'Fill all with…',
          rows: blanks,
          defaultValue: null,
        })
      }
      if (!canChangeColumns) continue
      for (const r of found.rows.filter(
        (x: any) => x.column_id === id && x.code === 'not_option'
      )) {
        const spelling = mostCommon(r.spellings as string[])
        offers.push({
          kind: 'add_option',
          columnId: id,
          value: spelling,
          label: `Add ${spelling} as an option`,
          rows: r.rows,
        })
      }
      const long = total(id, ['too_long'])
      if (long && column.type === 'text') {
        offers.push({
          kind: 'make_long_text',
          columnId: id,
          label: `Make ${column.name} Long text`,
          rows: long,
        })
      }
    }
    return offers
  }

  /** Edit a waiting row's cells (typed text), check it again, and save it once it fits (4.4). */
  static async edit(
    actor: Actor,
    rowId: number,
    cells: Record<string, string>,
    expectedVersion: number
  ) {
    return RowsToFix.retry(actor, rowId, {
      expectedVersion,
      columnIds: Object.keys(cells),
      change: (current) => {
        for (const [columnId, text] of Object.entries(cells))
          current[columnId] = { kind: 'text', text }
      },
    })
  }

  /**
   * Fix a kind of problem for all the rows that have it, or the selected
   * ones. A fix that changes a column needs the right to change columns.
   * Each row is retried in its own transaction.
   */
  static async groupFix(actor: Actor, table: DataTable, fix: GroupFix, rowIds?: number[]) {
    const shape = await TableCatalog.shape(table)
    const column = shape.columns.find((c) => c.id === fix.columnId)
    if (!column) throw new WaitingRowClosed('That column is not in this table.')
    if (fix.kind === 'fill' && !fix.value.trim()) {
      throw new FixNotPossible('Type the value to fill with.')
    }
    const codes: Record<GroupFix['kind'], string[]> = {
      round: ['has_decimals', 'too_many_decimals'],
      add_option: ['not_option'],
      fill: ['blank'],
      make_long_text: ['too_long'],
    }
    if (fix.kind === 'make_long_text' && column.type !== 'text') {
      throw new FixNotPossible('Only a Text column can become Long text.')
    }
    if (fix.kind === 'add_option' || fix.kind === 'make_long_text') {
      await actor.bouncer.with(TablePolicy).authorize('changeColumns', table)
      await TableCatalog.changeColumn(
        table,
        column.id!,
        fix.kind === 'add_option' ? { addOption: fix.value } : { type: 'long_text' }
      )
    }
    const query = RowToFix.query().where({ table_id: table.id, status: 'open' })
    if (rowIds?.length) query.whereIn('id', rowIds)
    const open = await query.orderBy('row_number')
    const candidates = open.filter((row) =>
      row.problems.some(
        (p) =>
          p.columnId === column.id &&
          codes[fix.kind].includes(p.reason.code) &&
          (fix.kind !== 'add_option' || (p.value ?? '').toLowerCase() === fix.value.toLowerCase())
      )
    )
    let fixed = 0
    for (const row of candidates) {
      const result = await RowsToFix.retry(actor, row.id, {
        note: fix.kind === 'round' ? 'rounded' : undefined,
        change: (current) => {
          const cell = current[String(column.id)] ?? blank
          if (fix.kind === 'fill') current[String(column.id)] = { kind: 'text', text: fix.value }
          if (fix.kind === 'round') {
            const places = column.type === 'currency' ? (column.decimalPlaces ?? 2) : 0
            const written = cell.kind === 'number' ? String(cell.value) : (shownText(cell) ?? '')
            const rounded = new Decimal(written.replaceAll(',', '')).toDecimalPlaces(
              places,
              Decimal.ROUND_HALF_UP
            )
            current[String(column.id)] = { kind: 'text', text: rounded.toFixed(places) }
          }
        },
      })
      if (result.status !== 'open') fixed++
    }
    return { fixed, open: candidates.length - fixed }
  }

  /** Discard waiting rows with a reason; they stay visible under Discarded and never join the table. */
  static async discard(actor: Actor, table: DataTable, rowIds: number[], reason: string) {
    const rows = await RowToFix.query()
      .where({ table_id: table.id, status: 'open' })
      .whereIn('id', rowIds)
    for (const row of rows) {
      await actor.bouncer
        .with(RowToFixPolicy)
        .authorize('discard', { tableId: row.tableId, action: row.action })
    }
    await db
      .from('rows_to_fix')
      .whereIn(
        'id',
        rows.map((r) => r.id)
      )
      .where('status', 'open')
      .update({
        status: 'discarded',
        discarded_reason: reason,
        updated_at: new Date(),
        version: db.raw('version + 1'),
      })
    return { discarded: rows.length }
  }

  /**
   * Assign waiting rows to someone who can fix them ("Assign and discuss"),
   * or to nobody. Assigning needs the right to fix the rows too.
   */
  static async assign(actor: Actor, table: DataTable, rowIds: number[], assigneeId: number | null) {
    await actor.bouncer.with(RowToFixPolicy).authorize('assign', { tableId: table.id })
    if (assigneeId !== null) {
      const assignee = await User.findOrFail(assigneeId)
      const actions = await db
        .from('rows_to_fix')
        .where({ table_id: table.id, status: 'open' })
        .whereIn('id', rowIds)
        .distinct('action')
      const fixers = await fixersOf(table, {
        add: actions.some((a) => a.action === 'add'),
        edit: actions.some((a) => a.action === 'update'),
      })
      if (!fixers.some((p) => p.id === assignee.id)) {
        throw new FixNotPossible(`${assignee.displayName} can't fix rows in ${table.name}.`)
      }
    }
    const assigned = await db
      .from('rows_to_fix')
      .where({ table_id: table.id, status: 'open' })
      .whereIn('id', rowIds)
      .update({ assigned_to: assigneeId, updated_at: new Date() })
    return { assigned: Array.isArray(assigned) ? assigned.length : Number(assigned) }
  }

  /** Comment on a waiting row: anyone who can view the table may. */
  static async comment(actor: Actor, rowId: number, body: string) {
    const row = await RowToFix.findOrFail(rowId)
    await actor.bouncer.with(RowToFixPolicy).authorize('comment', { tableId: row.tableId })
    await db.table('row_to_fix_comments').insert({
      row_to_fix_id: row.id,
      user_id: actor.user.id,
      body,
      created_at: new Date(),
    })
    return { commented: true }
  }

  /**
   * The one path a fix takes: the table's import lock (V10), then the
   * import (KEY SHARE, refused once undone) and the row (FOR UPDATE) [R8], refuse a stale edit [R5], apply
   * the change, check the row with RecordStore, and save it once it fits.
   */
  private static async retry(
    actor: Actor,
    rowId: number,
    options: {
      expectedVersion?: number
      /** The columns an edit writes; each must be one of the table's. */
      columnIds?: string[]
      change?: (cells: Record<string, SourceCell>) => void
      note?: string
    }
  ): Promise<RowToFixView> {
    return db.transaction(async (trx) => {
      const head = await RowToFix.findOrFail(rowId, { client: trx })
      // V10: first in the lock order, the table's import lock: a fix waits for
      // a running import into the table, and gives up after a few seconds.
      await trx.rawQuery("SET LOCAL lock_timeout = '5s'")
      try {
        await lockTable(trx, head.tableId)
      } catch (error: any) {
        if (error?.code !== '55P03') throw error
        const busy = await DataTable.findOrFail(head.tableId)
        throw new TableBusy(busy.name)
      }
      // Lucid's builder has forShare/forUpdate but no KEY SHARE: the mode that
      // lets progress writes through yet conflicts with undo's FOR UPDATE [R8].
      const locked = await trx.rawQuery('SELECT status FROM imports WHERE id = ? FOR KEY SHARE', [
        head.importId,
      ])
      const imp = locked.rows[0] as { status: string } | undefined
      if (imp?.status === 'undone') throw new WaitingRowClosed('This row’s import was undone.')
      const row = await RowToFix.query({ client: trx }).where('id', rowId).forUpdate().firstOrFail()
      // Changing a waiting row's cells needs the right to add or edit records;
      // saving it as a record needs the right its action needs (below).
      await actor.bouncer
        .with(RowToFixPolicy)
        .authorize('edit', { tableId: row.tableId, action: row.action })
      const table = await DataTable.findOrFail(row.tableId, { client: trx })
      const ctx = await readContext(table, [row.importId], trx)
      if (options.columnIds?.some((id) => !ctx.shape.columns.some((c) => String(c.id) === id))) {
        throw new FixNotPossible('That column is not in this table.')
      }
      await attachPositions([row], trx)
      if (options.expectedVersion !== undefined && row.version !== options.expectedVersion) {
        const by = row.updatedBy ? await trx.from('users').where('id', row.updatedBy).first() : null
        throw new StaleRowToFix(view(row, ctx), by?.full_name ?? by?.email ?? 'Someone')
      }
      if (row.status !== 'open') throw new WaitingRowClosed('This row is no longer waiting.')
      const current = { ...row.currentCells }
      options.change?.(current)
      row.currentCells = current
      const open = await RowToFix.query({ client: trx }).where({
        table_id: row.tableId,
        import_id: row.importId,
        status: 'open',
      })
      const { write, problems, action, matchedRecordId } = await decideRow(row, ctx, open, trx)
      row.version += 1
      row.updatedBy = actor.user.id
      row.action = action
      row.matchedRecord = matchedRecordId
      const maySave = await actor.bouncer
        .with(RowToFixPolicy)
        .allows('fix', { tableId: row.tableId, action })
      row.$extras.canSave = maySave
      if (problems.length === 0 && maySave) {
        const [saved] = await RecordStore.for(ctx.shape, trx).save([write], actor.user, {
          importId: row.importId,
          note: options.note,
        })
        if (saved.result === 'problems') {
          row.problems = saved.problems
        } else {
          // An update that changes nothing still closes the row: the record holds its values.
          row.status = saved.result === 'added' ? 'added' : 'updated'
          row.recordId = saved.recordId
          row.problems = []
        }
      } else {
        // Still doesn't fit, or fits but I may not save it: the row stays open.
        row.problems = problems
      }
      row.useTransaction(trx)
      await row.save()
      await attachPeople([row], trx)
      return view(row, ctx)
    })
  }

  /**
   * Export the rows I see as an .xlsx with their current values: from one
   * import, Row, Reason, then that file's columns in order (a skipped column
   * gets the file's value, Q16); from several, Row, File, Reason, then the
   * table's columns in table order.
   */
  static async export(actor: Actor, table: DataTable, filters: RowsToFixFilters) {
    await actor.bouncer.with(TablePolicy).authorize('view', table)
    const query = RowToFix.query().where({ table_id: table.id, status: filters.status ?? 'open' })
    if (filters.importId) query.where('import_id', filters.importId)
    let rows = await query.orderBy('import_id').orderBy('row_number')
    if (filters.problem) {
      rows = rows.filter((r) => r.problems.some((p) => reasonText(p.reason) === filters.problem))
    }
    const ctx = await readContext(
      table,
      rows.map((r) => r.importId)
    )
    const importIds = [...new Set(rows.map((r) => r.importId))]
    const out: unknown[][] = []
    if (importIds.length <= 1) {
      const fileColumns = importIds.length
        ? await db.from('import_columns').where('import_id', importIds[0]).orderBy('position')
        : []
      out.push(['Row', 'Reason', ...fileColumns.map((c) => c.header)])
      for (const row of rows) {
        out.push([
          row.rowNumber,
          describeProblems(row.problems),
          ...fileColumns.map((c) =>
            exportCell(
              c.column_id
                ? row.currentCells[String(c.column_id)]
                : row.originalCells[c.position - 1]
            )
          ),
        ])
      }
    } else {
      out.push(['Row', 'File', 'Reason', ...ctx.shape.columns.map((c) => c.name)])
      for (const row of rows) {
        out.push([
          row.rowNumber,
          ctx.fileNames.get(row.importId) ?? '',
          describeProblems(row.problems),
          ...ctx.shape.columns.map((c) => exportCell(row.currentCells[String(c.id)])),
        ])
      }
    }
    const sheet = XLSX.utils.aoa_to_sheet([])
    out.forEach((line, r) =>
      line.forEach((value, c) => {
        if (value === null || value === undefined) return
        sheet[XLSX.utils.encode_cell({ r, c })] =
          typeof value === 'object'
            ? (value as XLSX.CellObject)
            : typeof value === 'number'
              ? { t: 'n', v: value }
              : { t: 's', v: String(value) }
      })
    )
    sheet['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(out.length - 1, 0), c: Math.max(...out.map((l) => l.length), 1) - 1 },
    })
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Rows to fix')
    const bytes = XLSX.write(book, {
      type: 'buffer',
      bookType: 'xlsx',
      compression: true,
    }) as Buffer
    return { bytes, fileName: `${table.name} - rows to fix.xlsx` }
  }
}

/** A current cell as an export cell: numbers stay numbers with their format, text stays text. */
function exportCell(cell: SourceCell | undefined): XLSX.CellObject | null {
  if (!cell) return null
  switch (cell.kind) {
    case 'text':
      return cell.text === '' ? null : { t: 's', v: cell.text }
    case 'number':
      return { t: 'n', v: cell.value, z: cell.format === 'General' ? undefined : cell.format }
    case 'boolean':
      return { t: 'b', v: cell.value }
    case 'error':
      return { t: 's', v: cell.shown }
    default:
      return null
  }
}
