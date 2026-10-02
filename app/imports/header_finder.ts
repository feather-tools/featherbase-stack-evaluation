/**
 * Find the header row ("Find the header row") and name the columns.
 */
import type { SourceCell } from '#shared/types'
import { filledCount, type SheetRow } from './workbook.js'

/** The first row with at least two filled cells; the first filled row for a one-column sheet. */
export function guessHeaderRow(rows: SheetRow[]): number | null {
  const table = rows.find((row) => filledCount(row) >= 2)
  if (table) return table.rowNumber
  return rows.find((row) => filledCount(row) > 0)?.rowNumber ?? null
}

/** How a cell reads as text on screen. */
export function cellText(cell: SourceCell | undefined): string {
  if (!cell) return ''
  switch (cell.kind) {
    case 'text':
      return cell.text
    case 'number':
      return cell.shown
    case 'boolean':
      return cell.value ? 'TRUE' : 'FALSE'
    case 'error':
      return cell.shown
    default:
      return ''
  }
}

/** The data rows under the header, and what is left out: rows above it and empty rows. */
export function splitRows(rows: SheetRow[], headerRow: number | null) {
  const header = headerRow === null ? null : (rows.find((r) => r.rowNumber === headerRow) ?? null)
  const below = headerRow === null ? rows : rows.filter((r) => r.rowNumber > headerRow)
  const data = below.filter((r) => filledCount(r) > 0)
  const width = Math.max(header?.cells.length ?? 0, ...data.map((r) => r.cells.length), 0)
  return {
    header,
    data,
    width,
    aboveHeader: headerRow === null ? 0 : headerRow - 1,
    emptyRows: below.length - data.length,
  }
}

/** Column names: the header's text; "Column 3" when blank or without a header; "Name (2)" when repeated. */
export function columnNames(header: SheetRow | null, width: number): string[] {
  const seen = new Map<string, number>()
  return Array.from({ length: width }, (_, i) => {
    const base = header ? cellText(header.cells[i]).trim() : ''
    const name = base || `Column ${i + 1}`
    const key = name.toLowerCase()
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    return count === 1 ? name : `${name} (${count})`
  })
}
