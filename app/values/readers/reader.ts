import type { CellRead, ColumnReading, ColumnShape } from '../types.js'
import type { SourceCell } from '#shared/types'

/**
 * One column type's rules (design.md §2.1). `read` decides whether a cell
 * fits a column of this type and what is stored. `looksLike` is the
 * suggestion's rule, for the types where it differs from reading (Percent,
 * Currency, Phone, Date & time, numbers versus date cells); without it,
 * `read` is used.
 *
 * Blank, Excel error, "no saved value" and unstorable characters are handled
 * before a reader is called, so a reader only sees text, numbers and
 * booleans.
 */
export interface Reader {
  read(cell: SourceCell, column: ColumnShape, reading: ColumnReading): CellRead
  looksLike?(cell: SourceCell, reading: ColumnReading): boolean
}
