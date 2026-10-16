/**
 * How a stored value is shown, on the review, in the table view and in
 * messages: the "Shown" column of the reading-cell-values tables.
 * Used by the server and the browser alike.
 */
import { DateTime } from 'luxon'
import { Decimal } from './decimal.js'
import { currencySymbol } from './currencies.js'
import type { ColumnType, DateOrder, StoredValue } from './types.js'

export type DisplayColumn = {
  type: ColumnType
  decimalPlaces?: number | null
  currency?: string | null
  /** A date column's own display pattern, from its cells' format (V8). */
  dateFormat?: string | null
}
export type Viewer = { dateOrder: DateOrder; timeZone: string }

function group(fixed: string): string {
  const negative = fixed.startsWith('-')
  const [int, frac] = (negative ? fixed.slice(1) : fixed).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${frac !== undefined ? `.${frac}` : ''}`
}

/**
 * A number as Excel's General format shows it (a column without fixed
 * decimal places): up to 15 significant digits, in scientific notation when
 * very small or very large ("1.23E-16", "1.2E+20").
 */
function general(d: InstanceType<typeof Decimal>): string {
  const exact = d.toSignificantDigits(15)
  if (!d.isZero() && (d.abs().lt('1e-9') || d.abs().gte('1e15'))) {
    return exact.toExponential().replace(/e([+-])(\d+)$/, (_, sign, digits) => {
      return `E${sign}${digits.padStart(2, '0')}`
    })
  }
  return group(exact.toString())
}

/**
 * A number at the column's decimal places. A value that would show as 0 at
 * those places (1.23E-16 at 2) is shown in scientific notation instead, so it
 * never looks like zero. Without decimal places the value is shown as stored.
 */
export function formatNumber(value: string, places: number | null | undefined): string {
  const d = new Decimal(value)
  if (places === null || places === undefined) return general(d)
  const smallest = new Decimal(10).pow(-places)
  if (!d.isZero() && d.abs().lt(smallest.div(2))) {
    return d.toExponential(Math.max(places, 0)).replace('e', 'E')
  }
  return group(d.toFixed(places))
}

export function formatDate(isoDate: string, order: DateOrder): string {
  const [y, m, d] = isoDate.split('-')
  if (order === 'mdy') return `${m}/${d}/${y}`
  if (order === 'ymd') return `${y}-${m}-${d}`
  return `${d}/${m}/${y}`
}

/** A date as its column shows it: the column's pattern (V8), else the viewer's order. */
function showDate(isoDate: string, pattern: string | null | undefined, viewer: Viewer) {
  if (!pattern) return formatDate(isoDate, viewer.dateOrder)
  return DateTime.fromISO(isoDate, { zone: 'utc' }).toFormat(pattern, { locale: 'en-GB' })
}

export function formatDateTime(iso: string, viewer: Viewer, pattern?: string | null): string {
  const local = DateTime.fromISO(iso, { zone: 'utc' }).setZone(viewer.timeZone)
  // A column's whole pattern, its time part included (to the minute, second or millisecond).
  if (pattern && /H/.test(pattern.replace(/'[^']*'/g, ''))) {
    return local.toFormat(pattern, { locale: 'en-GB' })
  }
  return `${showDate(local.toISODate()!, pattern, viewer)} ${local.toFormat('HH:mm')}`
}

export function formatValue(value: StoredValue, column: DisplayColumn, viewer: Viewer): string {
  if (value === null || value === undefined) return ''
  switch (column.type) {
    case 'whole_number':
    case 'number':
      return formatNumber(String(value), column.type === 'whole_number' ? 0 : column.decimalPlaces)
    case 'currency': {
      const shown = formatNumber(String(value), column.decimalPlaces ?? 2)
      const symbol = currencySymbol(column.currency)
      return shown.startsWith('-') ? `-${symbol}${shown.slice(1)}` : `${symbol}${shown}`
    }
    case 'percent':
      return `${formatNumber(String(value), column.decimalPlaces)}%`
    case 'date':
      return showDate(String(value), column.dateFormat, viewer)
    case 'date_time':
      return formatDateTime(String(value), viewer, column.dateFormat)
    case 'yes_no':
      return value ? 'Yes' : 'No'
    case 'multiple_choice':
      return Array.isArray(value) ? value.join(', ') : String(value)
    default:
      return String(value)
  }
}
