import { DateTime } from 'luxon'
import type { Reader } from './reader.js'
import { misfit, type CellRead } from '../types.js'
import type { SourceCell } from '#shared/types'
import { parseFormat } from '../number_format.js'
import { hasTime, isoDate, serialToParts, type DateParts } from '../excel_dates.js'

function dateCellParts(cell: SourceCell): DateParts | null {
  if (cell.kind !== 'number' || parseFormat(cell.format).kind !== 'date') return null
  return serialToParts(cell.value, cell.date1904 === true)
}

/** Date: the date a date cell holds. A date with a time doesn't fit (Q7). */
export const date: Reader = {
  read(cell): CellRead {
    const parts = dateCellParts(cell)
    if (!parts || hasTime(parts)) return misfit('not_date')
    return { fits: true, value: isoDate(parts) }
  },
}

/** Date & time: the wall-clock time a cell holds, read in the column's time zone, to the ms. */
export const dateTime: Reader = {
  read(cell, _column, reading): CellRead {
    const parts = dateCellParts(cell)
    if (!parts) return misfit('not_date')
    const at = DateTime.fromObject(parts, { zone: reading.timeZone })
    if (!at.isValid) return misfit('not_date')
    return { fits: true, value: at.toUTC().toISO()! }
  },
  /** The suggestion's "a date with a time". */
  looksLike(cell) {
    const parts = dateCellParts(cell)
    if (!parts || cell.kind !== 'number') return false
    return hasTime(parts) || parseFormat(cell.format).dateHasTime === true
  },
}
