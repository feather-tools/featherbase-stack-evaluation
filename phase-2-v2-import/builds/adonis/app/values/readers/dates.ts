import { DateTime } from 'luxon'
import type { Reader } from './reader.js'
import { misfit, type CellRead, type ColumnReading } from '../types.js'
import type { SourceCell } from '#shared/types'
import { parseFormat } from '../number_format.js'
import { hasTime, isoDate, serialToParts, type DateParts } from '../excel_dates.js'
import { fitsOtherOrder, looksLikeTextDate, textDateIn } from '../text_dates.js'

function dateCellParts(cell: SourceCell): DateParts | null {
  if (cell.kind !== 'number' || parseFormat(cell.format).kind !== 'date') return null
  return serialToParts(cell.value, cell.date1904 === true)
}

/**
 * The date and time a cell holds: a date cell's serial, or a text date read
 * in the column's one order. Text in the other order doesn't fit, with its
 * own reason.
 */
function partsOf(cell: SourceCell, reading: ColumnReading): DateParts | CellRead {
  if (cell.kind === 'text') {
    const parts = textDateIn(cell.text, reading.dateOrder)
    if (parts) return parts
    if (fitsOtherOrder(cell.text, reading.dateOrder)) {
      return misfit('not_date_in_order', { order: reading.dateOrder === 'mdy' ? 'mdy' : 'dmy' })
    }
    return misfit('not_date')
  }
  return dateCellParts(cell) ?? misfit('not_date')
}

const isRead = (x: DateParts | CellRead): x is CellRead => 'fits' in x

/** Date: the date a cell holds. A date with a time doesn't fit (Q7). */
export const date: Reader = {
  read(cell, _column, reading): CellRead {
    const parts = partsOf(cell, reading)
    if (isRead(parts)) return parts
    if (hasTime(parts)) return misfit('not_date')
    return { fits: true, value: isoDate(parts) }
  },
  looksLike(cell) {
    if (cell.kind === 'text') {
      const text = cell.text.trim()
      const parts = textDateIn(text, 'dmy') ?? textDateIn(text, 'mdy')
      return parts !== null && !hasTime(parts)
    }
    const parts = dateCellParts(cell)
    return parts !== null && !hasTime(parts)
  },
}

/** Date & time: the wall-clock time a cell holds, read in the column's time zone, to the ms. */
export const dateTime: Reader = {
  read(cell, _column, reading): CellRead {
    const parts = partsOf(cell, reading)
    if (isRead(parts)) return parts
    const at = DateTime.fromObject(parts, { zone: reading.timeZone })
    if (!at.isValid) return misfit('not_date')
    return { fits: true, value: at.toUTC().toISO()! }
  },
  /** The suggestion's "a date with a time". */
  looksLike(cell) {
    if (cell.kind === 'text') {
      const text = cell.text.trim()
      if (!looksLikeTextDate(text)) return false
      const parts = textDateIn(text, 'dmy') ?? textDateIn(text, 'mdy')
      return parts !== null && hasTime(parts)
    }
    const parts = dateCellParts(cell)
    if (!parts || cell.kind !== 'number') return false
    return hasTime(parts) || parseFormat(cell.format).dateHasTime === true
  },
}
