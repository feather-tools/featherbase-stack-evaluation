// Preparing an import, private to imports/: parse -> settle the columns -> each row's intent.
// prepare() is shared by plan() (the wizard) and the job, so the two can't disagree.
import { normalise } from '../../shared/normalise'
import { n } from '../../shared/wording'
import type { Actor } from '../access'
import { shownText, type LinkIndex, type ReadingDefaults, type SourceCell } from '../cells'
import type { Executor } from '../db/client'
import { targetOf, type CheckTarget, type RowIntent } from '../records'
import type { ImportRowRef } from '../rows-to-fix'
import type { SheetInfo } from '../spreadsheet'
import type { ImportChoices } from './choices'
import { BLANK, mappingProblem, namesProblem, settleColumns, type PreparedColumn } from './columns'
import { chooseDestination, type Destination } from './destinations'
import { workbookOf } from './files'
import { NEW_TABLE_MODE, resolveMode, type ModeView } from './mode'

export type Prepared = {
  /** for a new table: the column its records show as (position in the file, and its name) */
  displayColumn: { position: number; name: string } | null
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
  const { columns, links } = await settleColumns(db, actor, { grid, headerRow, headers, names, dataRows, choices, destination, defaults })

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

  // what a new table's records show as: my choice, else the first Text column that isn't the key, else the key, else the first
  const displayOf = existing ? undefined : kept.find((c) => c.position === choices.displayColumn)
    ?? kept.find((c) => c.choice.type === 'text' && !c.choice.key) ?? kept.find((c) => c.choice.key) ?? kept[0]
  const displayColumn = displayOf ? { position: displayOf.position, name: displayOf.choice.name } : null
  const resolved: ImportChoices = {
    fileId: choices.fileId,
    sheet,
    header: headerRow ? { row: headerRow } : { none: true },
    destination: destination.kind === 'new' ? { kind: 'new', moduleId: destination.moduleId, name: destination.name } : { kind: 'existing', tableId: destination.tableId },
    startedFromModuleId: choices.startedFromModuleId,
    columns: Object.fromEntries(columns.map((c) => [String(c.position), c.choice])),
    ...(displayColumn ? { displayColumn: displayColumn.position } : {}),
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
  return { displayColumn, ignored, mode, links, columnsProblem, fileName, fileKind: workbook.kind, problem, sheets, sheet, grid, headerRow, dataRows, emptyRows, destination, columns, target, intents, resolved }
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

