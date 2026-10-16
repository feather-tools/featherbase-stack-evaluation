import type { Reader } from './reader.js'
import { misfit, type CellRead, type ColumnReading } from '../types.js'
import type { SourceCell } from '#shared/types'
import type { Decimal } from '#shared/decimal'
import { parseFormat } from '../number_format.js'
import { fromExcelNumber, parseNumberText, splitCurrencyText } from '../numbers_text.js'

/** The number a cell holds, or null. A date cell holds a date, not a number. */
function numberOf(cell: SourceCell): Decimal | null {
  if (cell.kind === 'number') {
    return parseFormat(cell.format).kind === 'date' ? null : fromExcelNumber(cell.value)
  }
  if (cell.kind === 'text') return parseNumberText(cell.text)
  return null
}

/**
 * A value written with a leading zero (00042, or a number cell shown as
 * 00043 by its format) is a code: never a number or a phone (F2).
 */
export function hasLeadingZero(cell: SourceCell): boolean {
  const written = cell.kind === 'number' ? cell.shown : cell.kind === 'text' ? cell.text : ''
  return /^[+-]?0\d/.test(written.trim())
}

/** Plain number cells, not dates, percents, currencies or codes: what the suggestion counts as a number. */
function isPlainNumberCell(cell: SourceCell): boolean {
  if (hasLeadingZero(cell)) return false
  if (cell.kind === 'text') return true
  if (cell.kind !== 'number') return false
  const kind = parseFormat(cell.format).kind
  return kind === 'general' || kind === 'number' || kind === 'text'
}

export const wholeNumber: Reader = {
  read(cell) {
    const n = numberOf(cell)
    if (n === null) return misfit('not_whole_number')
    if (!n.isInteger()) return misfit('has_decimals')
    return { fits: true, value: n.toString() }
  },
  looksLike(cell) {
    const n = isPlainNumberCell(cell) ? numberOf(cell) : null
    return n !== null && n.isInteger()
  },
}

export const number: Reader = {
  read(cell) {
    const n = numberOf(cell)
    return n === null ? misfit('not_number') : { fits: true, value: n.toString() }
  },
  looksLike(cell) {
    return isPlainNumberCell(cell) && numberOf(cell) !== null
  },
}

/** The currency a cell is written in, if it says ("₹1,200.00", a "[$$-409]" format). */
export function currencyOf(cell: SourceCell): string | undefined {
  if (cell.kind === 'number') return parseFormat(cell.format).currency
  if (cell.kind === 'text') return splitCurrencyText(cell.text).currency
  return undefined
}

function readCurrency(cell: SourceCell, reading: ColumnReading): CellRead {
  let n: Decimal | null = null
  if (cell.kind === 'text') {
    n = parseNumberText(splitCurrencyText(cell.text).rest)
  } else {
    n = numberOf(cell)
  }
  if (n === null) return misfit('not_number')
  const expected = reading.currency ?? 'INR'
  const found = currencyOf(cell)
  if (found && found !== expected) return misfit('other_currency', { found, expected })
  const places = reading.decimalPlaces ?? 2
  if (n.decimalPlaces() > places) return misfit('too_many_decimals', { currency: expected })
  return { fits: true, value: n.toFixed(places) }
}

export const currency: Reader = {
  read: (cell, _column, reading) => readCurrency(cell, reading),
  /** The suggestion counts only Excel currency cells ("an Excel currency cell"). */
  looksLike(cell) {
    return cell.kind === 'number' && parseFormat(cell.format).kind === 'currency'
  },
}

/** Whether a cell is a plain number (not an Excel percent cell, not text with %). */
export function isPlainPercentNumber(cell: SourceCell): boolean {
  if (cell.kind === 'number') {
    const kind = parseFormat(cell.format).kind
    return kind === 'general' || kind === 'number'
  }
  return cell.kind === 'text' && parseNumberText(cell.text) !== null
}

/**
 * Percent: stored as the percentage. An Excel percent cell holding 0.125 is
 * 12.5; text "12.5%" is 12.5; a plain number is the percentage itself (12.5
 * is 12.5%), or a fraction (0.125 is 12.5%) when I choose "Read as fractions".
 */
export const percent: Reader = {
  read(cell, _column, reading) {
    if (cell.kind === 'number') {
      const kind = parseFormat(cell.format).kind
      if (kind === 'date' || kind === 'currency') return misfit('not_percentage')
      const n = fromExcelNumber(cell.value)
      const asFraction = kind === 'percent' || reading.percentReading === 'fractions'
      return { fits: true, value: (asFraction ? n.times(100) : n).toString() }
    }
    if (cell.kind === 'text') {
      const text = cell.text.trim()
      if (text.endsWith('%')) {
        const n = parseNumberText(text.slice(0, -1))
        return n === null ? misfit('not_percentage') : { fits: true, value: n.toString() }
      }
      const n = parseNumberText(text)
      if (n === null) return misfit('not_percentage')
      return {
        fits: true,
        value: (reading.percentReading === 'fractions' ? n.times(100) : n).toString(),
      }
    }
    return misfit('not_percentage')
  },
  /** The suggestion counts only Excel percent cells ("an Excel percent cell"). */
  looksLike(cell) {
    return cell.kind === 'number' && parseFormat(cell.format).kind === 'percent'
  },
}
