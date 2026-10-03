// What an Excel number format says about a value: percent, currency, decimal places,
// date or date and time (and how far the time is shown). SheetJS formats values but
// doesn't describe formats, so this is ours (FRAMEWORK-USAGE.md, hand-rolled).
import * as XLSX from 'xlsx'
import type { DateShownAs, TimeShownTo } from '../../shared/types'

export type FormatInfo =
  | { kind: 'general' }
  | { kind: 'text' }
  | { kind: 'number'; decimals: number }
  | { kind: 'percent'; decimals: number }
  | { kind: 'currency'; currency: string; decimals: number }
  | { kind: 'date'; order?: DateShownAs }
  | { kind: 'datetime'; timeShownTo: TimeShownTo; order?: DateShownAs }

/** Currency symbols we recognise, to ISO 4217. */
export const SYMBOL_TO_CURRENCY: Record<string, string> = {
  '₹': 'INR', 'Rs': 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', 'LKR': 'LKR', 'Rs.': 'INR',
}

export function classifyFormat(fmt: string): FormatInfo {
  if (!fmt || fmt === 'General') return { kind: 'general' }
  if (fmt === '@') return { kind: 'text' }
  const section = firstSection(fmt)
  const { code, literals } = stripLiterals(section)
  if (XLSX.SSF.is_date(section)) {
    const hasTime = /[hs]/i.test(code) || /\b(AM\/PM|A\/P)\b/i.test(code)
    const order = dateOrderOf(code)
    if (!hasTime) return { kind: 'date', ...(order ? { order } : {}) }
    const timeShownTo: TimeShownTo = /s+\.0+/i.test(code) ? 'milliseconds' : /s/i.test(code) ? 'seconds' : 'minutes'
    return { kind: 'datetime', timeShownTo, ...(order ? { order } : {}) }
  }
  const decimals = (code.match(/\.([0#?]+)/)?.[1] ?? '').length
  if (code.includes('%')) return { kind: 'percent', decimals }
  const currency = findCurrency(literals, code)
  if (currency) return { kind: 'currency', currency, decimals }
  if (/[0#?]/.test(code)) return { kind: 'number', decimals }
  return { kind: 'general' }
}

function firstSection(fmt: string): string {
  let inQuote = false
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i]
    if (ch === '"') inQuote = !inQuote
    else if (ch === '\\') i++
    else if (ch === ';' && !inQuote) return fmt.slice(0, i)
  }
  return fmt
}

/** Separate the format code from its literal text ("₹", \$, [$₹-4009]). */
function stripLiterals(section: string): { code: string; literals: string[] } {
  const literals: string[] = []
  let code = ''
  for (let i = 0; i < section.length; i++) {
    const ch = section[i]
    if (ch === '"') {
      const end = section.indexOf('"', i + 1)
      literals.push(section.slice(i + 1, end < 0 ? undefined : end))
      i = end < 0 ? section.length : end
    } else if (ch === '\\') {
      literals.push(section[i + 1] ?? '')
      i++
    } else if (ch === '[') {
      const end = section.indexOf(']', i)
      const inner = section.slice(i + 1, end < 0 ? undefined : end)
      if (inner.startsWith('$')) literals.push(inner.slice(1).split('-')[0])
      i = end < 0 ? section.length : end
    } else if (ch === '_' || ch === '*') {
      i++ // padding instructions
    } else code += ch
  }
  return { code, literals }
}

function findCurrency(literals: string[], code: string): string | undefined {
  for (const lit of literals) {
    const t = lit.trim()
    if (SYMBOL_TO_CURRENCY[t]) return SYMBOL_TO_CURRENCY[t]
    for (const sym of ['₹', '€', '£', '¥', '$']) if (t.includes(sym)) return SYMBOL_TO_CURRENCY[sym]
  }
  for (const sym of ['₹', '€', '£', '¥', '$']) if (code.includes(sym)) return SYMBOL_TO_CURRENCY[sym]
  return undefined
}

/**
 * The order a date format shows day, month and year: from the date part (before any hour), where
 * "d"/"dd" is the day ("ddd" names a weekday) and "m" is the month. Undefined when it shows no day.
 */
function dateOrderOf(code: string): DateShownAs | undefined {
  const datePart = code.split(/[hH]/)[0]
  const runs = [...datePart.matchAll(/([dmy])\1*/gi)].map((r) => r[0].toLowerCase())
  const day = runs.findIndex((r) => r[0] === 'd' && r.length <= 2)
  const month = runs.findIndex((r) => r[0] === 'm')
  const year = runs.findIndex((r) => r[0] === 'y')
  if (day < 0 || month < 0) return undefined
  if (year >= 0 && year < month && year < day) return 'year/month/day'
  return day < month ? 'day/month' : 'month/day'
}
