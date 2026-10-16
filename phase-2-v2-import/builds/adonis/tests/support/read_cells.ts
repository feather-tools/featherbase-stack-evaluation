/**
 * Reads cells the way an import does: the cells are written into a real
 * workbook, opened with the app's Workbook reader, and read into a column
 * with the app's Values module. So the held value, format and shown text
 * come from the parser, not from hand-made objects.
 */
import { openWorkbook } from '#imports/workbook'
import { decideReading, readCell } from '#values/main'
import type { ColumnShape, ColumnReading, PersonSettings, ReadingOverrides } from '#values/types'
import { formatValue } from '#shared/display'
import { describeProblem, reasonText } from '#shared/messages'
import type { SourceCell, StoredValue } from '#shared/types'
import { buildSheet, type ExcelCell } from './workbook_builder.js'

export const INDIA: PersonSettings = { timeZone: 'Asia/Kolkata', dateOrder: 'dmy', country: 'IN' }

/** Cells of one column, as the Workbook reader gives them. */
export function cellsOf(values: ExcelCell[]): SourceCell[] {
  const file = buildSheet([['Column'], ...values.map((v) => [v])])
  const workbook = openWorkbook(file, 'cells.xlsx')
  return workbook
    .rows(workbook.defaultSheet)
    .slice(1)
    .map((row) => row.cells[0] ?? { kind: 'blank' })
}

export type ReadResult =
  { fits: true; stored: StoredValue; shown: string } | { fits: false; reason: string }

/**
 * Read every cell into one column. A column without decimal places or a
 * currency is a new column: it takes them from its cells, as the review does.
 */
export function readColumn(
  shape: ColumnShape,
  values: ExcelCell[],
  options: { me?: PersonSettings; overrides?: ReadingOverrides; viewer?: PersonSettings } = {}
): { reading: ColumnReading; results: ReadResult[] } {
  const me = options.me ?? INDIA
  /** Who looks at the values: the importer, unless a test says otherwise. */
  const viewer = options.viewer ?? me
  const cells = cellsOf(values)
  const reading = decideReading(cells, shape, me, options.overrides ?? {})
  const shownColumn = {
    ...shape,
    decimalPlaces: reading.decimalPlaces,
    currency: reading.currency,
    dateFormat: reading.dateFormat,
  }
  const results = cells.map((cell): ReadResult => {
    const read = readCell(cell, shape, reading)
    if (!read.fits) return { fits: false, reason: reasonText(read.reason) }
    return { fits: true, stored: read.value, shown: formatValue(read.value, shownColumn, viewer) }
  })
  return { reading, results }
}

/** Read one cell into its own column (one case of a spec table). */
export function readOne(shape: ColumnShape, value: ExcelCell, me?: PersonSettings): ReadResult {
  return readColumn(shape, [value], { me }).results[0]
}

export function column(type: ColumnShape['type'], extra: Partial<ColumnShape> = {}): ColumnShape {
  return { name: 'Column', type, required: false, unique: false, ...extra }
}

/** The problem text of each cell that doesn't fit, as the review and Rows to fix show it. */
export function problemsOf(shape: ColumnShape, values: ExcelCell[], me: PersonSettings = INDIA) {
  const cells = cellsOf(values)
  const reading = decideReading(cells, shape, me, {})
  return cells.flatMap((cell) => {
    const read = readCell(cell, shape, reading)
    return read.fits
      ? []
      : [describeProblem({ column: shape.name, value: read.written ?? null, reason: read.reason })]
  })
}
