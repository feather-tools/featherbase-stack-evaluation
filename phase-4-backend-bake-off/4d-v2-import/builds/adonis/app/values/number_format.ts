/**
 * What an Excel number format says about a cell: whether it is a date, a
 * percent or a currency, and how many decimals it shows. SheetJS gives the
 * format string (`z`) but not its parts (FRAMEWORK-USAGE.md, hand-rolled).
 */
import * as XLSX from 'xlsx'
import { currencyBySpelling } from '#shared/currencies'

export type FormatInfo = {
  kind: 'general' | 'number' | 'percent' | 'currency' | 'date' | 'text'
  /** Decimals shown; null for General, which shows as many as needed. */
  decimals: number | null
  scientific: boolean
  currency?: string
  dateHasTime?: boolean
}

const cache = new Map<string, FormatInfo>()

/** Literal text and currency markers of a format section, and the rest. */
function split(section: string): { literals: string[]; code: string } {
  const literals: string[] = []
  let code = ''
  for (let i = 0; i < section.length; i++) {
    const ch = section[i]
    if (ch === '"') {
      const end = section.indexOf('"', i + 1)
      literals.push(section.slice(i + 1, end === -1 ? undefined : end))
      i = end === -1 ? section.length : end
    } else if (ch === '\\') {
      literals.push(section[i + 1] ?? '')
      i++
    } else if (ch === '[') {
      const end = section.indexOf(']', i + 1)
      const inside = section.slice(i + 1, end === -1 ? undefined : end)
      // [$₹-4009] or [$$-409]: a currency; [Red], [h], [>100]: not literal text
      if (inside.startsWith('$')) literals.push(inside.slice(1).split('-')[0])
      else if (/^[hms]+$/i.test(inside)) code += inside
      i = end === -1 ? section.length : end
    } else if (ch === '_' || ch === '*') {
      i++ // padding: _x and *x
    } else {
      code += ch
    }
  }
  return { literals, code }
}

function firstSection(format: string): string {
  let inQuotes = false
  for (let i = 0; i < format.length; i++) {
    if (format[i] === '"') inQuotes = !inQuotes
    if (format[i] === ';' && !inQuotes) return format.slice(0, i)
  }
  return format
}

function analyse(format: string): FormatInfo {
  if (!format || format === 'General') return { kind: 'general', decimals: null, scientific: false }
  if (format === '@') return { kind: 'text', decimals: null, scientific: false }
  const { literals, code } = split(firstSection(format))
  if (XLSX.SSF.is_date(format)) {
    return { kind: 'date', decimals: null, scientific: false, dateHasTime: /[hs]/i.test(code) }
  }
  const scientific = /E[+-]/i.test(code)
  const point = code.indexOf('.')
  const decimals = point === -1 ? 0 : (code.slice(point + 1).match(/^[0#?]+/)?.[0].length ?? 0)
  if (code.includes('%')) return { kind: 'percent', decimals, scientific }
  const symbolInCode = code.match(/[₹$€£¥]/)?.[0]
  const spelled = [...literals, symbolInCode ?? ''].map((l) => currencyBySpelling(l)).find(Boolean)
  if (spelled) return { kind: 'currency', decimals, scientific, currency: spelled.code }
  return { kind: 'number', decimals, scientific }
}

export function parseFormat(format: string): FormatInfo {
  let info = cache.get(format)
  if (!info) {
    info = analyse(format)
    cache.set(format, info)
  }
  return info
}
