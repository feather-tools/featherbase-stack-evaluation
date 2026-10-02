// The import pipeline's steps, private to imports/: parse -> map -> check -> preview.
// prepare() is shared by plan() (the wizard) and the job, so the two can't disagree.
import { asc, eq, inArray } from 'drizzle-orm'
import { display } from '../../shared/display'
import { normalise } from '../../shared/normalise'
import { TYPE_LABEL, type ColumnType, type Viewer } from '../../shared/types'
import { fitCount, groupedReasonText, importButton, leftOutText, misfitLine, n, noteView, previewCounts, reasonText, RULE_NOTES, type Problem } from '../../shared/wording'
import { isSupportedCountry } from 'libphonenumber-js/max'
import { callingCode } from '../cells/phones'
import { canCreateTablesIn, rightsOn, type Actor, type Rights } from '../access'
import { readColumn, suggestColumn, type ColumnReading, type LinkIndex, type ReadingDefaults, type SourceCell, type Suggestion } from '../cells'
import { shownText } from '../cells'
import type { Executor } from '../db/client'
import { moduleGrants, modules } from '../db/schema'
import { findLiveTableByName, getDesign, type ColumnDesign, type TableDesign } from '../designs'
import { linkIndexFor, targetOf, type CheckTarget, type RowIntent, type RowOutcome } from '../records'
import type { ImportRowRef } from '../rows-to-fix'
import type { SheetInfo } from '../spreadsheet'
import type { ColumnChoice, ImportChoices } from './choices'
import { importableTables, rank, type RankedOption } from './destinations'
import { workbookOf } from './files'

const BLANK: SourceCell = { kind: 'blank' }

export type ResolvedColumn = Required<Pick<ColumnChoice, 'skip' | 'action' | 'name' | 'type' | 'required' | 'unique' | 'key'>> & {
  settings: NonNullable<ColumnChoice['settings']>
  reading: NonNullable<ColumnChoice['reading']>
  /** for an existing table: the column it goes into */
  columnId?: number
}

type Modules = { id: number; name: string }[]
export type Destination =
  | { kind: 'new'; moduleId: number; moduleName: string; name: string; problem?: string; offer?: { tableId: number; label: string }; options: RankedOption[]; modules: Modules }
  | { kind: 'existing'; tableId: number; tableName: string; moduleId: number; moduleName: string; problem?: string; options: RankedOption[]; modules: Modules; design: TableDesign; rights: Rights }

export type PreparedColumn = {
  position: number
  header: string
  suggestion: Suggestion
  choice: ResolvedColumn
  cells: SourceCell[]
  reading: ColumnReading | null
  /** for a link column: the linked table's name, and its records' labels */
  linkTableName?: string
}

export type Prepared = {
  fileName: string
  /** choices an existing table sets aside, said in the plan */
  ignored: string[]
  mode: ModeView
  /** a problem with the columns' names that stops the import */
  columnsProblem?: string
  /** a problem with the file that stops the import */
  problem?: string
  fileKind: 'xlsx' | 'xls' | 'csv'
  sheets: SheetInfo[]
  sheet: string
  grid: SourceCell[][]
  headerRow: number | null
  dataRows: { rowNumber: number; cells: SourceCell[] }[]
  emptyRows: number
  destination: Destination
  columns: PreparedColumn[]
  target: CheckTarget
  intents: RowIntent<ImportRowRef>[]
  resolved: ImportChoices
  links: Record<number, LinkIndex>
}

export class PlanRefused extends Error {}

/**
 * The wizard plans again after every choice. Suggestions depend only on the sheet and header row, and a
 * column's reading only on its rule, so both are kept with the parsed sheet (whose cache is in files.ts):
 * a change re-reads only the column it touches. Results are never mutated after they're made.
 */
const memo = new WeakMap<SourceCell[][], Map<string, unknown>>()
function remember<T>(grid: SourceCell[][], key: string, make: () => T): T {
  let m = memo.get(grid)
  if (!m) memo.set(grid, (m = new Map()))
  if (!m.has(key)) {
    if (m.size > 2000) m.clear()
    m.set(key, make())
  }
  return m.get(key) as T
}

export async function prepare(db: Executor, choices: ImportChoices, actor: Actor, defaults: ReadingDefaults, opts: { uploadedBy: string; fresh?: boolean }): Promise<Prepared> {
  const { name: fileName, workbook } = await workbookOf(db, choices.fileId, opts.uploadedBy, { fresh: opts.fresh })
  const sheets = workbook.sheets
  const sheet = choices.sheet && sheets.some((s) => s.name === choices.sheet) ? choices.sheet : chooseSheet(sheets, (n) => workbook.read(n))
  const grid = workbook.read(sheet)

  const headerRow = choices.header && 'none' in choices.header ? null : choices.header?.row ?? detectHeader(grid)
  const width = Math.max(0, ...grid.map((r) => r.length))
  const headerCells = headerRow ? grid[headerRow - 1] ?? [] : []
  const headers = Array.from({ length: width }, (_, i) => shownText(headerCells[i] ?? BLANK).trim() || `Column ${i + 1}`)
  const names = uniqueNames(headers)

  const dataRows: Prepared['dataRows'] = []
  let emptyRows = 0
  for (let r = headerRow ?? 0; r < grid.length; r++) {
    const cells = grid[r]
    if (cells.every((c) => c.kind === 'blank')) emptyRows++
    else dataRows.push({ rowNumber: r + 1, cells })
  }

  const destination = await chooseDestination(db, choices, actor, fileName, names)
  const existing = destination.kind === 'existing' ? destination.design : null
  validateChoices(choices, names)
  const links = await linkIndexes(db, actor, headers, dataRows, choices)
  const byName = existing ? mapByName(names, existing) : []

  const columns: PreparedColumn[] = headers.map((header, i) => {
    const position = i + 1
    const cells = dataRows.map((r) => r.cells[i] ?? BLANK)
    const suggestion = remember(grid, `suggest:${headerRow}:${position}`, () => suggestColumn(cells, defaults))
    const given = choices.columns?.[String(position)] ?? {}
    const asNew = (action: 'add' | 'skip'): ResolvedColumn => ({
      action, skip: action === 'skip',
      name: given.name?.trim() ?? names[i],
      type: (given.type ?? suggestion.type) as ColumnType,
      required: given.required ?? false,
      unique: given.unique ?? false,
      key: existing ? false : given.key ?? false,
      settings: given.settings ?? {},
      reading: given.reading ?? {},
    })
    let choice: ResolvedColumn
    if (!existing) choice = asNew(given.skip ? 'skip' : 'add')
    else {
      const action = given.action ?? (given.columnId || byName[i] ? 'map' : 'skip')
      if (action === 'map') {
        // an existing table keeps its own columns and rules; only how the file is read is chosen here
        const col = existing.columns.find((c) => c.id === (given.columnId ?? byName[i]?.id))
        if (!col) throw new PlanRefused(given.columnId ? `That column isn't in ${existing.name} any more.` : `Choose the column ${names[i]} goes into.`)
        choice = {
          action, skip: false, columnId: col.id, name: col.name, type: col.type, required: col.required, unique: col.unique,
          key: col.id === existing.keyColumnId, settings: col.settings, reading: given.reading ?? {},
        }
      } else if (action === 'add') {
        if (destination.kind === 'existing' && !destination.rights.change_columns) throw new PlanRefused(`You can't change the columns of ${existing.name}.`)
        choice = asNew('add')
      } else choice = asNew('skip')
    }
    let reading: ColumnReading | null = null
    if (!choice.skip) {
      const rule = { type: choice.type, isNew: choice.action === 'add', settings: choice.settings, reading: choice.reading }
      // a column's reading depends only on its rule; links depend on the linked table, so they're read afresh
      reading = choice.type === 'link'
        ? readColumn(cells, rule, { defaults, links })
        : remember(grid, `read:${headerRow}:${position}:${JSON.stringify(rule)}:${JSON.stringify(defaults)}`, () => readColumn(cells, rule, { defaults, links }))
      choice.settings = { ...reading.settings } as ResolvedColumn['settings']
      choice.reading = { ...reading.reading }
    }
    const linkTableName = choice.type === 'link' && choice.settings.linkTableId ? links[choice.settings.linkTableId]?.tableName : undefined
    return { position, header, suggestion, choice, cells, reading, linkTableName }
  })

  const kept = columns.filter((c) => !c.choice.skip)
  const added = kept.filter((c) => c.choice.action === 'add')
  const keyOf = (c: PreparedColumn) => (c.choice.action === 'map' ? String(c.choice.columnId) : `new:${c.position}`)
  const addedCheck = added.map((c) => ({ key: keyOf(c), name: c.choice.name, required: c.choice.required || c.choice.key, unique: c.choice.unique || c.choice.key }))
  const target: CheckTarget = existing
    ? { ...targetOf(existing), columns: [...targetOf(existing).columns, ...addedCheck] }
    : { tableName: destination.kind === 'new' ? destination.name : '', columns: addedCheck }
  const mode = existing && destination.kind === 'existing' ? resolveMode(choices, existing, destination.rights) : NEW_TABLE_MODE
  const intents: RowIntent<ImportRowRef>[] = dataRows.map((row, r) => {
    const values: RowIntent['values'] = {}
    const original: ImportRowRef['original'] = {}
    const current: ImportRowRef['current'] = {}
    columns.forEach((c) => {
      const cell = row.cells[c.position - 1] ?? BLANK
      if (cell.kind !== 'blank') original[c.position] = cell
      if (!c.reading) return
      values[keyOf(c)] = c.reading.values[r]
      if (cell.kind !== 'blank') current[keyOf(c)] = cell
    })
    return {
      ref: { original, current }, rowNumber: row.rowNumber, action: mode.chosen, values,
      ...(mode.matchColumnId ? { matchColumn: String(mode.matchColumnId) } : {}),
    }
  })

  const resolved: ImportChoices = {
    fileId: choices.fileId,
    sheet,
    header: headerRow ? { row: headerRow } : { none: true },
    destination: destination.kind === 'new' ? { kind: 'new', moduleId: destination.moduleId, name: destination.name } : { kind: 'existing', tableId: destination.tableId },
    startedFromModuleId: choices.startedFromModuleId,
    columns: Object.fromEntries(columns.map((c) => [String(c.position), c.choice])),
    ...(existing ? { mode: mode.chosen, ...(mode.matchColumnId ? { matchColumnId: mode.matchColumnId } : {}) } : {}),
  }
  const problem = dataRows.length > ROW_LIMIT ? `This sheet has ${n(dataRows.length)} rows; the limit is ${n(ROW_LIMIT)} per import.` : undefined
  const columnsProblem = existing ? mappingProblem(kept, existing) : namesProblem(kept.map((c) => c.choice.name))
  // an existing table keeps its own columns: say which choices that set aside (F21)
  const ignored = existing ? columns.filter((c) => c.choice.action === 'map').flatMap((c) => {
    const g = choices.columns?.[String(c.position)]
    return g && (g.name !== undefined || g.type !== undefined || g.required !== undefined || g.unique !== undefined || g.key !== undefined || g.settings !== undefined)
      ? [`${c.header} keeps the name and type it has in ${existing.name}.`] : []
  }) : []
  return { ignored, mode, links, columnsProblem, fileName, fileKind: workbook.kind, problem, sheets, sheet, grid, headerRow, dataRows, emptyRows, destination, columns, target, intents, resolved }
}

/**
 * The first visible sheet with data under a header: its header row has at least two filled cells
 * and a row of data below it (Q29). Otherwise the first visible sheet with anything in it.
 */
function chooseSheet(sheets: SheetInfo[], read: (name: string) => SourceCell[][]): string {
  const visible = sheets.filter((s) => !s.hidden)
  const withHeader = visible.find((s) => {
    const grid = read(s.name)
    const r = firstRowWithTwo(grid)
    return r !== null && grid.slice(r).some((row) => row.some((c) => c.kind !== 'blank'))
  })
  return (withHeader ?? visible.find((s) => s.filledRows > 0) ?? sheets[0]).name
}

const filledIn = (row: SourceCell[]) => row.filter((c) => c.kind !== 'blank').length
function firstRowWithTwo(grid: SourceCell[][]): number | null {
  const i = grid.findIndex((row) => filledIn(row) >= 2)
  return i < 0 ? null : i + 1
}

export const ROW_LIMIT = 50_000

/** Choices the request can't hold: an unknown time zone, country or currency, or a link with no table. */
function validateChoices(choices: ImportChoices, names: string[]) {
  for (const [pos, c] of Object.entries(choices.columns ?? {})) {
    const name = c.name?.trim() || names[Number(pos) - 1] || `Column ${pos}`
    const tz = c.reading?.timeZone
    if (tz !== undefined && !isTimeZone(tz)) throw new PlanRefused(`"${tz}" isn't a time zone.`)
    const country = c.reading?.phoneCountry
    if (country !== undefined && !isSupportedCountry(country)) throw new PlanRefused(`"${country}" isn't a country.`)
    const currency = c.settings?.currency
    if (currency !== undefined && !CURRENCIES.has(currency)) throw new PlanRefused(`"${currency}" isn't a currency.`)
    if (c.type === 'link' && !c.settings?.linkTableId) throw new PlanRefused(`Choose the table ${name} links to.`)
  }
}

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'))
function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** A new table's column names must be filled in and differ, ignoring letter case and spaces. */
function namesProblem(names: string[]): string | undefined {
  if (names.some((n) => !n.trim())) return 'Give every column a name.'
  const seen = new Map<string, string>()
  for (const n of names) {
    const k = normalise(n)
    const first = seen.get(k)
    if (first !== undefined) return `Two columns are called ${first}. Give each column its own name.`
    seen.set(k, n.trim())
  }
}

/** For each column set to "Link to…": the linked table's records these cells name (Links). */
async function linkIndexes(db: Executor, actor: Actor, headers: string[], dataRows: Prepared['dataRows'], choices: ImportChoices) {
  const out: Record<number, LinkIndex> = {}
  for (const [pos, c] of Object.entries(choices.columns ?? {})) {
    const tableId = c.type === 'link' ? c.settings?.linkTableId : undefined
    if (tableId === undefined || c.skip) continue
    if (!(await rightsOn(db, actor, tableId)).view) throw new PlanRefused("You can't link to that table.")
    const i = Number(pos) - 1
    if (i < 0 || i >= headers.length) continue
    const texts = dataRows.map((r) => shownText(r.cells[i] ?? BLANK))
    out[tableId] = await linkIndexFor(db, await getDesign(db, tableId), texts)
  }
  return out
}

/** Repeated names get "(2)", "(3)"… so every column of the new table has its own name. */
function uniqueNames(headers: string[]): string[] {
  const seen = new Map<string, number>()
  return headers.map((h) => {
    const k = normalise(h)
    const count = (seen.get(k) ?? 0) + 1
    seen.set(k, count)
    return count === 1 ? h : `${h} (${count})`
  })
}

/** The first row with at least two filled cells; the first filled row when the sheet has one column. */
export function detectHeader(grid: SourceCell[][]): number | null {
  const width = Math.max(0, ...grid.map((r) => r.filter((c) => c.kind !== 'blank').length))
  for (let r = 0; r < grid.length; r++) {
    const filled = grid[r].filter((c) => c.kind !== 'blank').length
    if (filled >= 2 || (width === 1 && filled === 1)) return r + 1
  }
  return null
}

/** "suppliers-2026.xlsx" -> "Suppliers": no extension, dashes and underscores as spaces, trailing years and numbers dropped. */
export function tableNameFromFile(fileName: string): string {
  let s = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  while (/\s\d+$/.test(s)) s = s.replace(/\s\d+$/, '')
  s = s.trim() || 'Imported'
  return s[0].toUpperCase() + s.slice(1)
}

async function creatableModules(db: Executor, actor: Actor) {
  if (actor.isAdmin) return db.select({ id: modules.id, name: modules.name }).from(modules).orderBy(asc(modules.name))
  const grants = await db.select({ moduleId: moduleGrants.moduleId }).from(moduleGrants)
    .where(eq(moduleGrants.userId, actor.id))
  const ids = grants.map((g) => g.moduleId)
  if (!ids.length) return []
  const all = await db.select({ id: modules.id, name: modules.name }).from(modules).where(inArray(modules.id, ids)).orderBy(asc(modules.name))
  const allowed = await Promise.all(all.map((m) => canCreateTablesIn(db, actor, m.id)))
  return all.filter((_, i) => allowed[i])
}

export type Mode = 'add' | 'update' | 'add-or-update'
export type ModeView = {
  chosen: Mode
  offered: Mode[]
  matchColumnId: number | null
  needsMatchColumn: boolean
  matchOptions: { id: number; name: string }[]
  why: string
}
const NEW_TABLE_MODE: ModeView = { chosen: 'add', offered: ['add'], matchColumnId: null, needsMatchColumn: false, matchOptions: [], why: 'A new table: every row is added.' }

/**
 * Add every row, Update matching rows, or both (Add or update rows). Offered by my rights (Who can
 * import) and by whether anything can be matched: the key column, or a unique column I choose.
 */
function resolveMode(choices: ImportChoices, design: TableDesign, rights: Rights): ModeView {
  const key = design.columns.find((c) => c.id === design.keyColumnId)
  const uniques = design.columns.filter((c) => c.unique)
  const offered: Mode[] = []
  if (rights.add) offered.push('add')
  if (rights.edit && uniques.length) offered.push('update')
  if (rights.add && rights.edit && uniques.length) offered.push('add-or-update')
  if (!offered.length) throw new PlanRefused(`Nothing in ${design.name} can be matched, and you can't add records to it.`)
  const fallback: Mode = key && offered.includes('update') ? 'update' : offered[0]
  const chosen = choices.mode ?? fallback
  if (!offered.includes(chosen)) throw new PlanRefused("That way of importing isn't offered for this table.")
  const matchColumnId = chosen === 'add' ? null : choices.matchColumnId ?? key?.id ?? null
  if (matchColumnId !== null && !uniques.some((c) => c.id === matchColumnId)) throw new PlanRefused('Rows can match only on the key column or a unique column.')
  const why = choices.mode ? 'Chosen by you.' : key && chosen === 'update' ? `Chosen because ${key.name} is the key column.`
    : offered.length === 1 ? 'The only way offered.' : 'Chosen because the table has no key column.'
  return {
    chosen, offered, matchColumnId, why,
    needsMatchColumn: chosen !== 'add' && matchColumnId === null,
    matchOptions: uniques.map((c) => ({ id: c.id, name: c.name })),
  }
}

/** Each table column takes one file column, and added columns need names of their own. */
function mappingProblem(kept: PreparedColumn[], design: TableDesign): string | undefined {
  const seen = new Set<number>()
  for (const c of kept) if (c.choice.action === 'map') {
    if (seen.has(c.choice.columnId!)) return `Two file columns go into ${c.choice.name}. Skip one of them.`
    seen.add(c.choice.columnId!)
  }
  const added = kept.filter((c) => c.choice.action === 'add')
  return added.length ? namesProblem([...design.columns.map((c) => c.name), ...added.map((c) => c.choice.name)]) : undefined
}

/** The file's columns mapped to an existing table's by name, ignoring letter case and spaces. */
function mapByName(names: string[], design: TableDesign): (ColumnDesign | undefined)[] {
  const used = new Set<number>()
  return names.map((n) => {
    const col = design.columns.find((c) => !used.has(c.id) && normalise(c.name) === normalise(n))
    if (col) used.add(col.id)
    return col
  })
}

async function chooseDestination(db: Executor, choices: ImportChoices, actor: Actor, fileName: string, columnNames: string[]): Promise<Destination> {
  const mods = await creatableModules(db, actor)
  const options = rank(await importableTables(db, actor), columnNames, fileName, choices.startedFromModuleId)
  const wanted = choices.destination
  const existingId = wanted?.kind === 'existing' ? wanted.tableId : wanted ? undefined : options[0]?.tableId
  if (existingId !== undefined) {
    const allowed = (await importableTables(db, actor)).find((t) => t.tableId === existingId)
    if (!allowed) throw new PlanRefused("You can't import into this table.")
    const design = await getDesign(db, existingId)
    const rights = await rightsOn(db, actor, design.id)
    return { kind: 'existing', tableId: design.id, tableName: design.name, moduleId: allowed.moduleId, moduleName: allowed.moduleName, options, modules: mods, design, rights }
  }
  const asked = wanted?.kind === 'new' ? wanted : undefined
  // a new table only where I can create tables (Who can import)
  if (asked?.moduleId !== undefined && !mods.some((m) => m.id === asked.moduleId)) {
    const [m] = await db.select({ name: modules.name }).from(modules).where(eq(modules.id, asked.moduleId))
    throw new PlanRefused(m ? `You can't create tables in ${m.name}.` : 'Not found.')
  }
  const moduleId = asked?.moduleId ?? choices.startedFromModuleId
  const mod = mods.find((m) => m.id === moduleId) ?? mods[0]
  if (!mod) throw new PlanRefused("You can't create tables in any module, and no table you can import into matches this file.")
  const name = (asked?.name ?? tableNameFromFile(fileName)).trim()
  if (!name) return { kind: 'new', moduleId: mod.id, moduleName: mod.name, name, options, modules: mods, problem: 'Give the table a name.' }
  const taken = await findLiveTableByName(db, mod.id, name)
  const offer = taken && (await importableTables(db, actor)).some((t) => t.tableId === taken.id) ? { tableId: taken.id, label: `Import into ${taken.name}` } : undefined
  return {
    kind: 'new', moduleId: mod.id, moduleName: mod.name, name, options, modules: mods,
    ...(taken ? { problem: `${mod.name} already has a table called ${taken.name}.` } : {}),
    ...(offer ? { offer } : {}),
  }
}

// ---- the plan's views ----

export type ColumnReview = {
  position: number
  header: string
  skip: boolean
  /** for an existing table: goes into a column, is skipped, or is added as a new column */
  action: 'map' | 'skip' | 'add'
  columnId: number | null
  name: string
  type: ColumnType
  typeLabel: string
  why: string
  required: boolean
  unique: boolean
  key: boolean
  settings: ResolvedColumn['settings']
  reading: ResolvedColumn['reading']
  samples: string[]
  dontFit: number
  total: number
  fitText: string
  misfits: { row: number; value: string; reason: string; text: string }[]
  ruleNotes: string[]
  notes: { kind: string; text: string; action?: string }[]
}

export function columnReviews(p: Prepared, viewer: Viewer, outcomes: RowOutcome[], links: Record<number, LinkIndex> = {}): ColumnReview[] {
  const total = p.dataRows.length
  return p.columns.map((c) => {
    const readings = c.reading?.values ?? []
    const misfits = readings.flatMap((r, i) => (r.kind === 'misfit'
      ? [{ row: p.dataRows[i].rowNumber, value: r.written, reason: reasonText(r.misfit.code, r.misfit.params), text: misfitLine(p.dataRows[i].rowNumber, r.written) }] : []))
    const linkLabel = (id: number) => links[c.choice.settings.linkTableId!]?.labelOf.get(id) ?? String(id)
    const samples = readings.filter((r) => r.kind !== 'blank').slice(0, 3).map((r) =>
      r.kind === 'value'
        ? c.choice.type === 'link' ? linkLabel(r.value as number) : display(r.value, { type: c.choice.type, settings: c.choice.settings }, viewer)
        : r.kind === 'misfit' ? r.written : '')
    // what the table's own rules will do to this column (required, key, unique)
    const key = p.destination.kind === 'existing' ? String(c.choice.columnId) : `new:${c.position}`
    const count = (code: string) => outcomes.reduce((n, o) => n + o.problems.filter((pr) => pr.columnId === key && pr.code === code).length, 0)
    const ruleNotes: string[] = []
    if (!c.choice.skip && (c.choice.required || c.choice.key) && count('blank')) ruleNotes.push(RULE_NOTES.blankRequired(count('blank')))
    if (!c.choice.skip && c.choice.key && count('repeated_in_file')) ruleNotes.push(RULE_NOTES.repeatedKey(count('repeated_in_file')))
    else if (!c.choice.skip && c.choice.unique && count('repeated_in_file')) ruleNotes.push(RULE_NOTES.repeatedValue(count('repeated_in_file')))
    const notes = (c.reading?.notes ?? []).map((note) => noteView(note, callingCode))
    return {
      position: c.position, header: c.header, skip: c.choice.skip, action: c.choice.action, columnId: c.choice.columnId ?? null,
      name: c.choice.name, type: c.choice.type,
      typeLabel: c.choice.type === 'link' ? `Link to ${c.linkTableName ?? '…'}` : TYPE_LABEL[c.choice.type],
      why: c.choice.action === 'map' ? `Goes into ${c.choice.name}`
        : c.choice.action === 'skip' && p.destination.kind === 'existing' ? 'No column of this name'
        : c.choice.type === c.suggestion.type ? c.suggestion.why : `Chosen by you; suggested ${TYPE_LABEL[c.suggestion.type]}`,
      required: c.choice.required, unique: c.choice.unique, key: c.choice.key,
      settings: c.choice.settings, reading: c.choice.reading,
      samples, ruleNotes, dontFit: misfits.length, total, fitText: c.choice.skip ? 'skipped' : fitCount(misfits.length, total), misfits, notes,
    }
  })
}

const TYPING_ABOVE = 1000
const RULE_CODES = new Set<string>(['blank', 'repeated_in_file', 'already_exists', 'key_no_match'])

export type PreviewView = {
  /** what stops the import, when it isn't the destination's own problem */
  problem?: string
  counts: { added: number; updated: number; unchanged: number; toFix: number }
  countsText: string
  leftOut: string | null
  warnings: string[]
  needsTyping: number | null
  grouped: string[]
  button: string
  canImport: boolean
  designVersion: number | null
}

export function previewOf(p: Prepared, outcomes: RowOutcome[]): PreviewView {
  const counts = {
    added: outcomes.filter((o) => o.kind === 'add').length,
    updated: outcomes.filter((o) => o.kind === 'update').length,
    unchanged: outcomes.filter((o) => o.kind === 'unchanged').length,
    toFix: outcomes.filter((o) => o.kind === 'fix').length,
  }
  const groups = new Map<string, { p: Problem; n: number }>()
  for (const o of outcomes) for (const pr of o.problems) {
    const k = `${pr.columnId}|${pr.code}|${JSON.stringify(pr.params ?? {})}`
    const g = groups.get(k)
    if (g) g.n++
    else groups.set(k, { p: pr, n: 1 })
  }
  return {
    counts,
    countsText: previewCounts(counts, p.destination.kind === 'new'),
    leftOut: leftOutText(p.headerRow ? p.headerRow - 1 : 0, p.emptyRows),
    // value problems before the table's rules, as on each row
    grouped: [...groups.values()].sort((a, b) => Number(RULE_CODES.has(a.p.code)) - Number(RULE_CODES.has(b.p.code)))
      .map(({ p: pr, n }) => groupedReasonText(pr.column, pr.code, pr.params, n)),
    button: importButton(counts, p.destination.kind === 'new'),
    ...(p.columnsProblem ?? p.problem ? { problem: p.columnsProblem ?? p.problem } : {}),
    canImport: !p.problem && !p.columnsProblem && !p.destination.problem && !p.mode.needsMatchColumn && p.dataRows.length > 0,
    // Updates can't be undone; a large update needs its count typed (Import the rows)
    warnings: counts.updated ? [`${n(counts.updated)} rows will be updated. Undo can't restore their old values.`] : [],
    needsTyping: counts.updated > TYPING_ABOVE ? counts.updated : null,
    designVersion: p.destination.kind === 'existing' ? p.destination.design.designVersion : null,
  }
}
