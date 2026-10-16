// Settling the file's columns, private to imports/: what each column is (its choice, or the
// existing table's column it goes into), then the link indexes for the columns that are links,
// then every kept column read. One function does all three in that order, so a link column is
// read the same way whether it was chosen as "Link to…" or mapped onto a table's link column.
import { normalise } from '../../shared/normalise'
import type { ColumnType } from '../../shared/types'
import { isSupportedCountry } from 'libphonenumber-js/max'
import { rightsOn, type Actor } from '../access'
import { readColumn, shownText, suggestColumn, type ColumnReading, type LinkIndex, type ReadingDefaults, type SourceCell, type Suggestion } from '../cells'
import type { Executor } from '../db/client'
import { getDesign, type ColumnDesign, type TableDesign } from '../designs'
import { linkIndexFor } from '../records'
import { PlanRefused, type ColumnChoice, type ImportChoices } from './choices'
import type { Destination } from './destinations'

export const BLANK: SourceCell = { kind: 'blank' }

export type ResolvedColumn = Required<Pick<ColumnChoice, 'skip' | 'action' | 'name' | 'type' | 'required' | 'unique' | 'key'>> & {
  settings: NonNullable<ColumnChoice['settings']>
  reading: NonNullable<ColumnChoice['reading']>
  /** for an existing table: the column it goes into */
  columnId?: number
}

export type PreparedColumn = {
  position: number
  header: string
  suggestion: Suggestion
  choice: ResolvedColumn
  cells: SourceCell[]
  reading: ColumnReading | null
  /** for a link column: the linked table's name */
  linkTableName?: string
  /** a name I gave that another column already had, saved with " (2)" */
  renamed?: { as: string; other: string }
}

type DataRow = { rowNumber: number; cells: SourceCell[] }

export type SettleInput = {
  grid: SourceCell[][]
  headerRow: number | null
  headers: string[]
  names: string[]
  dataRows: DataRow[]
  choices: ImportChoices
  destination: Destination
  defaults: ReadingDefaults
}

/** Every column's choice, link indexes from those choices, then every kept column read. */
export async function settleColumns(db: Executor, actor: Actor, input: SettleInput): Promise<{ columns: PreparedColumn[]; links: Record<number, LinkIndex> }> {
  const { grid, headerRow, headers, names, dataRows, choices, destination, defaults } = input
  validateChoices(choices, names)
  const byName = destination.kind === 'existing' ? mapByName(names, destination.design) : []
  // 1. what each column is
  const settled = headers.map((header, i) => {
    const position = i + 1
    const cells = dataRows.map((r) => r.cells[i] ?? BLANK)
    const suggestion = remember(grid, `suggest:${headerRow}:${position}`, () => suggestColumn(cells, defaults))
    const choice = resolveChoice(choices.columns?.[String(position)] ?? {}, names[i], suggestion, destination, byName[i])
    return { position, header, cells, suggestion, choice } as { position: number; header: string; cells: SourceCell[]; suggestion: Suggestion; choice: ResolvedColumn; renamed?: { as: string; other: string } }
  })
  if (destination.kind === 'new') giveOwnNames(settled, choices)
  // 2. the linked tables' records these cells name, from the settled types
  const links = await linkIndexes(db, actor, settled)
  // 3. every kept column read by its rule
  const columns = settled.map(({ position, header, cells, suggestion, choice, renamed }): PreparedColumn => {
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
    return { position, header, suggestion, choice, cells, reading, linkTableName, ...(renamed ? { renamed } : {}) }
  })
  return { columns, links }
}

/**
 * A new table's columns each get their own name, ignoring letter case and skipped columns: the names
 * that came from the file stay, and a name I gave that another column has gets " (2)", " (3)"…
 */
function giveOwnNames(settled: { position: number; choice: ResolvedColumn; renamed?: { as: string; other: string } }[], choices: ImportChoices) {
  const mine = (c: { position: number }) => choices.columns?.[String(c.position)]?.name !== undefined
  const kept = settled.filter((c) => !c.choice.skip)
  const taken = new Map<string, string>()
  for (const c of kept.filter((c) => !mine(c))) taken.set(normalise(c.choice.name), c.choice.name)
  for (const c of kept.filter(mine)) {
    const other = taken.get(normalise(c.choice.name))
    if (other !== undefined && c.choice.name.trim()) {
      let n = 2
      while (taken.has(normalise(`${c.choice.name} (${n})`))) n++
      c.choice.name = `${c.choice.name} (${n})`
      c.renamed = { as: c.choice.name, other }
    }
    taken.set(normalise(c.choice.name), c.choice.name)
  }
}

/** A new table's column as chosen; an existing table's column as the table has it (only its reading is chosen). */
function resolveChoice(given: ColumnChoice, name: string, suggestion: Suggestion, destination: Destination, sameName: ColumnDesign | undefined): ResolvedColumn {
  const existing = destination.kind === 'existing' ? destination.design : null
  const asNew = (action: 'add' | 'skip'): ResolvedColumn => ({
    action, skip: action === 'skip',
    name: given.name?.trim() ?? name,
    type: (given.type ?? suggestion.type) as ColumnType,
    required: given.required ?? false,
    unique: given.unique ?? false,
    key: existing ? false : given.key ?? false,
    settings: given.settings ?? {},
    reading: given.reading ?? {},
  })
  if (!existing) return asNew(given.skip ? 'skip' : 'add')
  const action = given.action ?? (given.columnId || sameName ? 'map' : 'skip')
  if (action === 'map') {
    const col = existing.columns.find((c) => c.id === (given.columnId ?? sameName?.id))
    if (!col) throw new PlanRefused(given.columnId ? `${given.name ?? name} no longer exists in ${existing.name}; start a new import.` : `Choose the column ${name} goes into.`)
    return {
      action, skip: false, columnId: col.id, name: col.name, type: col.type, required: col.required, unique: col.unique,
      key: col.id === existing.keyColumnId, settings: col.settings, reading: given.reading ?? {},
    }
  }
  if (action === 'add') {
    if (destination.kind === 'existing' && !destination.rights.change_columns) throw new PlanRefused(`You can't change the columns of ${existing.name}.`)
    return asNew('add')
  }
  return asNew('skip')
}

/**
 * For every kept link column, the linked table's records its cells name (Links). A new "Link to…"
 * column needs the right to view the linked table; a column mapped onto a table's link column
 * links where that table already links.
 */
async function linkIndexes(db: Executor, actor: Actor, settled: { cells: SourceCell[]; choice: ResolvedColumn }[]) {
  const texts = new Map<number, string[]>()
  for (const { cells, choice } of settled) {
    const tableId = choice.type === 'link' && !choice.skip ? choice.settings.linkTableId : undefined
    if (tableId === undefined) continue
    if (choice.action === 'add' && !(await rightsOn(db, actor, tableId)).view) throw new PlanRefused("You can't link to that table.")
    texts.set(tableId, [...(texts.get(tableId) ?? []), ...cells.map(shownText)])
  }
  const out: Record<number, LinkIndex> = {}
  for (const [tableId, t] of texts) out[tableId] = await linkIndexFor(db, await getDesign(db, tableId), t)
  return out
}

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
export function namesProblem(names: string[]): string | undefined {
  if (names.some((n) => !n.trim())) return 'Give every column a name.'
  const long = names.find((n) => n.trim().length > 100)
  if (long !== undefined) return `The column name “${long.trim()}” is longer than 100 characters. Rename it.`
  const seen = new Map<string, string>()
  for (const n of names) {
    const k = normalise(n)
    const first = seen.get(k)
    if (first !== undefined) return `Two columns are called ${first}. Give each column its own name.`
    seen.set(k, n.trim())
  }
}

/** Each table column takes one file column, and added columns need names of their own. */
export function mappingProblem(kept: PreparedColumn[], design: TableDesign): string | undefined {
  const seen = new Set<number>()
  for (const c of kept) if (c.choice.action === 'map') {
    if (seen.has(c.choice.columnId!)) return `Two file columns go into ${c.choice.name}. Skip one of them.`
    seen.add(c.choice.columnId!)
  }
  const added = kept.filter((c) => c.choice.action === 'add')
  return added.length ? namesProblem([...design.columns.map((c) => c.name), ...added.map((c) => c.choice.name)]) : undefined
}

/** The file's columns mapped to an existing table's by name, ignoring letter case and spaces. */
export function mapByName(names: string[], design: TableDesign): (ColumnDesign | undefined)[] {
  const used = new Set<number>()
  return names.map((n) => {
    const col = design.columns.find((c) => !used.has(c.id) && normalise(c.name) === normalise(n))
    if (col) used.add(col.id)
    return col
  })
}

