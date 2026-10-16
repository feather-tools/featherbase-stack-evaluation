// How a stored value is shown in its column (design.md §2.8): decimal places, currency,
// percent, a date's order as its cells showed it (else the viewer's), the viewer's time zone, and
// how far a time is shown.
// Pure string arithmetic on decimal strings, so nothing is rounded twice.
import type { ColumnSettings, ColumnType, DateShownAs, Stored, Viewer } from './types'
import { currencySymbol } from './wording'

export type DisplayColumn = { type: ColumnType; settings: ColumnSettings }

export function display(value: Stored | null | undefined, column: DisplayColumn, viewer: Viewer): string {
  if (value === null || value === undefined || value === '') return ''
  const s = column.settings
  switch (column.type) {
    // numbers, currency and percentages are shown with thousands separators (scientific notation stays as it is)
    case 'whole_number':
      return group(fixed(String(value), 0))
    case 'number':
      return group(s.decimals == null ? general(String(value)) : fixed(String(value), s.decimals))
    case 'currency':
      return currencySymbol(s.currency ?? 'INR') + group(fixed(String(value), s.decimals ?? 2))
    case 'percent':
      return group(s.decimals == null ? general(String(value)) : fixed(String(value), s.decimals)) + '%'
    case 'yes_no':
      return value ? 'Yes' : 'No'
    case 'date':
      return dateText(String(value), s.dateShownAs ?? viewer.dateOrder)
    case 'datetime':
      return dateTimeText(String(value), viewer, s.dateShownAs ?? viewer.dateOrder, s.timeShownTo ?? 'minutes')
    case 'multiple_choice':
      return Array.isArray(value) ? value.join(', ') : String(value)
    default:
      return String(value)
  }
}

// ---- numbers, as decimal strings ----

type Parts = { neg: boolean; int: string; frac: string }
function parts(v: string): Parts {
  let s = v.trim()
  const neg = s.startsWith('-')
  if (neg || s.startsWith('+')) s = s.slice(1)
  if (/e/i.test(s)) s = expand(s)
  const [int, frac = ''] = s.split('.')
  return { neg, int: int.replace(/^0+(?=\d)/, '') || '0', frac }
}

/** 1.23e-16 -> 0.000000000000000123, without floats. */
function expand(s: string): string {
  const [m, e] = s.toLowerCase().split('e')
  const exp = Number(e)
  const [i, f = ''] = m.split('.')
  const digits = i + f
  let point = i.length + exp
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length)
  return digits.slice(0, point) + '.' + digits.slice(point)
}

/** Round half away from zero to `places`, as Excel shows it. */
export function fixed(v: string, places: number): string {
  const p = parts(v)
  let digits = p.int + p.frac.padEnd(places, '0').slice(0, places)
  const next = p.frac[places]
  if (next !== undefined && next >= '5') digits = addOne(digits)
  const int = digits.slice(0, digits.length - places) || '0'
  const frac = digits.slice(digits.length - places)
  const out = places ? `${int}.${frac}` : int
  const zero = /^[0.]*$/.test(out)
  return (p.neg && !zero ? '-' : '') + out
}

function addOne(d: string): string {
  const a = d.split('')
  let i = a.length - 1
  while (i >= 0) {
    if (a[i] === '9') { a[i] = '0'; i-- } else { a[i] = String(Number(a[i]) + 1); break }
  }
  return (i < 0 ? '1' : '') + a.join('')
}

function group(v: string): string {
  if (/e/i.test(v)) return v
  const neg = v.startsWith('-')
  const [int, frac] = (neg ? v.slice(1) : v).split('.')
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return (neg ? '-' : '') + g + (frac !== undefined ? '.' + frac : '')
}

/** Like Excel's General format: up to 15 significant digits, scientific when tiny or huge (Q16). */
export function general(v: string): string {
  const p = parts(v)
  const all = (p.int + p.frac).replace(/^0+/, '')
  if (all === '') return '0'
  const firstSig = (p.int === '0' ? -(p.frac.search(/[1-9]/) + 1) : p.int.length - 1) // exponent
  if (firstSig < -9 || firstSig >= 15) {
    const sig = all.replace(/0+$/, '').slice(0, 15)
    const mant = sig.length > 1 ? `${sig[0]}.${sig.slice(1)}` : sig
    const exp = firstSig < 0 ? `E-${String(-firstSig).padStart(2, '0')}` : `E+${String(firstSig).padStart(2, '0')}`
    return (p.neg ? '-' : '') + mant + exp
  }
  const frac = p.frac.replace(/0+$/, '')
  return (p.neg ? '-' : '') + p.int + (frac ? '.' + frac : '')
}

// ---- dates ----

function dmy(y: string, m: string, d: string, order: DateShownAs) {
  return order === 'year/month/day' ? `${y}-${m}-${d}` : order === 'month/day' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`
}

function dateText(v: string, order: DateShownAs): string {
  const [y, m, d] = v.split('-')
  return dmy(y, m, d, order)
}

function dateTimeText(iso: string, viewer: Viewer, order: DateShownAs, to: 'minutes' | 'seconds' | 'milliseconds'): string {
  const date = new Date(iso)
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: viewer.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  const get = (t: string) => f.formatToParts(date).find((p) => p.type === t)!.value
  let time = `${get('hour')}:${get('minute')}`
  if (to !== 'minutes') time += `:${get('second')}`
  if (to === 'milliseconds') time += `.${String(date.getUTCMilliseconds()).padStart(3, '0')}`
  return `${dmy(get('year'), get('month'), get('day'), order)} ${time}`
}
