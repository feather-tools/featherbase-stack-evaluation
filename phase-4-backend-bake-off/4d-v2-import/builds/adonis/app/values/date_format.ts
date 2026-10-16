/**
 * How a date column shows its dates (V8, owner decision 1f): the cells'
 * own format, as a Luxon pattern for the date part ("dd/MM/yyyy",
 * "d LLL yyyy"). Times are always shown to the minute (Q8).
 */
import type { DateOrder } from '#shared/types'

const TOKENS: Record<string, string> = {
  yyyy: 'yyyy',
  yyy: 'yyyy',
  yy: 'yy',
  y: 'yy',
  mmmmm: 'LLLLL',
  mmmm: 'LLLL',
  mmm: 'LLL',
  mm: 'MM',
  m: 'M',
  dddd: 'cccc',
  ddd: 'ccc',
  dd: 'dd',
  d: 'd',
}

/** The date part of an Excel number format as a Luxon pattern; null when there is none. */
export function datePattern(excelFormat: string): string | null {
  // The first section, without locale and colour brackets.
  const section = excelFormat.split(';')[0].replace(/\[[^\]]*\]/g, '')
  let pattern = ''
  for (let i = 0; i < section.length; i++) {
    const ch = section[i]
    if (ch === '"') {
      const end = section.indexOf('"', i + 1)
      const text = section.slice(i + 1, end === -1 ? undefined : end)
      if (text) pattern += `'${text.replaceAll("'", "''")}'`
      i = end === -1 ? section.length : end
    } else if (ch === '\\') {
      pattern += /[a-z]/i.test(section[i + 1] ?? '')
        ? `'${section[i + 1]}'`
        : (section[i + 1] ?? '')
      i++
    } else if (/[hHsS]/.test(ch) || /^am\/pm|^a\/p/i.test(section.slice(i))) {
      break // the time part starts
    } else if (/[ymdYMD]/.test(ch)) {
      let run = ch
      while (section[i + 1]?.toLowerCase() === ch.toLowerCase()) run += section[++i]
      pattern += TOKENS[run.toLowerCase()] ?? ''
    } else if (/[a-z]/i.test(ch)) {
      pattern += `'${ch}'`
    } else {
      pattern += ch
    }
  }
  pattern = pattern.replace(/[\s,:.\-/]+$/, '')
  return /[yMLdc]/.test(pattern.replace(/'[^']*'/g, '')) ? pattern : null
}

const TIME_PATTERNS = { minute: 'HH:mm', second: 'HH:mm:ss', millisecond: 'HH:mm:ss.SSS' } as const

/** How finely an Excel date-and-time format shows its times. */
export function timePrecisionOf(excelFormat: string): 'minute' | 'second' | 'millisecond' {
  const code = excelFormat.split(';')[0].replace(/"[^"]*"|\[[^\]]*\]/g, '')
  if (/ss\.0/i.test(code)) return 'millisecond'
  if (/ss/i.test(code)) return 'second'
  return 'minute'
}

/** A Date & time column's whole display pattern: its date part, then its time to that precision. */
export function dateTimePattern(datePart: string, precision: keyof typeof TIME_PATTERNS) {
  return `${datePart} ${TIME_PATTERNS[precision]}`
}

/** The pattern for dates written as text, in the order they were read. */
export function orderPattern(order: DateOrder): string {
  if (order === 'mdy') return 'MM/dd/yyyy'
  if (order === 'ymd') return 'yyyy-MM-dd'
  return 'dd/MM/yyyy'
}
