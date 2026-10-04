/**
 * Values: reading cell values (`tables/reading-cell-values`) and suggesting a
 * type (`How a type is suggested`). The interface is these three functions;
 * the readers behind them are internal (design.md §2.1).
 */
import type { SourceCell } from '#shared/types'
import type { CellRead, ColumnReading, ColumnShape, LinkIndex } from './types.js'
import { blank, misfit } from './types.js'
import { isBlank, readerFor } from './registry.js'
import { parseFormat } from './number_format.js'
import { fromExcelNumber } from './numbers_text.js'

export { decideReading, timeZoneName } from './reading.js'
export { suggestType } from './suggest.js'
export { shownText } from './readers/text.js'

/**
 * Read one cell into one column: whether it fits, and what is stored.
 * Blank cells fit (required columns are the table's rule, checked by
 * RecordStore). Error cells, formulas without a saved value and characters
 * Postgres can't hold never fit.
 */
export function readCell(
  cell: SourceCell,
  column: ColumnShape,
  reading: ColumnReading,
  links?: LinkIndex
): CellRead {
  if (isBlank(cell, column.type)) return blank
  const read = readKnownCell(cell, column, reading, links)
  if (read.fits) return read
  // A NUL is shown as ␀ wherever the value is shown (and stored with a problem);
  // the cell itself keeps it (G2).
  return { ...read, written: writtenText(cell)?.replaceAll('\u0000', '␀') ?? null }
}

function readKnownCell(
  cell: SourceCell,
  column: ColumnShape,
  reading: ColumnReading,
  links?: LinkIndex
): CellRead {
  if (cell.kind === 'error') return misfit('excel_error')
  if (cell.kind === 'no-saved-value') return misfit('no_saved_value')
  if (cell.kind === 'text' && cell.text.includes('\u0000')) return misfit('unstorable_character')
  return readerFor(column.type).read(cell, column, reading, links)
}

/**
 * A cell as people see it in the file: its text, the number it holds (the
 * shown text for a date), TRUE/FALSE, the error; null when there is no value.
 */
export function writtenText(cell: SourceCell): string | null {
  switch (cell.kind) {
    case 'blank':
    case 'no-saved-value':
      return null
    case 'text':
      return cell.text
    case 'number':
      return parseFormat(cell.format).kind === 'date'
        ? cell.shown
        : fromExcelNumber(cell.value).toString()
    case 'boolean':
      return cell.value ? 'TRUE' : 'FALSE'
    case 'error':
      return cell.shown
  }
}
