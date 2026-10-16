// One reader per column type. Internal to cells/: callers use readColumn (index.ts).
import { TZDate } from '@date-fns/tz'
import type { ColumnSettings, ColumnType, Stored } from '../../shared/types'
import { currencySymbol, type ReasonCode } from '../../shared/wording'
import type { DateOrder } from '../../shared/types'
import type { Change, LinkIndex, ReadingChoices, Reading, SourceCell } from './types'
import { canonical, fromExcel, parseNumberText } from './numbers'
import { looksLikePhone, tidyPhone } from './phones'
import { parseTextDate, wallClockOf } from './textdates'

export type Settled = {
  links?: LinkIndex
  settings: ColumnSettings
  reading: ReadingChoices & { timeZone: string; dateOrder: DateOrder; phoneCountry?: string }
}
type Reader = (cell: SourceCell, s: Settled) => Reading | Draft

const value = (v: Stored, changed?: Change): Reading => ({ kind: 'value', value: v, ...(changed ? { changed } : {}) })
type Draft = { kind: 'misfit'; misfit: { code: ReasonCode; params?: Record<string, string | number> } }
const misfit = (code: ReasonCode, params?: Record<string, string | number>): Draft => ({ kind: 'misfit', misfit: { code, params } })

/** The text a cell shows, for Text columns and for reporting a value that doesn't fit. */
export function shownText(cell: SourceCell): string {
  switch (cell.kind) {
    case 'blank': case 'no-saved-value': return ''
    case 'text': return cell.text
    default: return cell.shown
  }
}

const text: Reader = (cell, s) => {
  if (cell.kind !== 'text') return value(shownText(cell))
  const kept = s.reading.keepSpaces ? cell.text : cell.text.trim()
  if (kept === '') return { kind: 'blank' }
  if (kept.length > 255) return misfit('too_long')
  return value(kept, kept !== cell.text ? 'trimmed' : undefined)
}

const longText: Reader = (cell) => value(cell.kind === 'text' ? cell.text : shownText(cell))

function number(kind: 'whole_number' | 'number' | 'currency'): Reader {
  const notNumber: ReasonCode = kind === 'whole_number' ? 'not_whole_number' : 'not_a_number'
  return (cell, s) => {
    let d
    let found: string | undefined
    if (cell.kind === 'number') {
      d = fromExcel(cell.value)
      if (cell.format.kind === 'currency') found = cell.format.currency
    } else if (cell.kind === 'text') {
      const parsed = parseNumberText(cell.text, { currency: kind === 'currency' })
      if (!parsed) return misfit(notNumber)
      d = parsed.value
      found = parsed.currency
    } else return misfit(notNumber)

    if (kind === 'whole_number') return d.isInteger() ? value(canonical(d)) : misfit('has_decimals')
    if (kind === 'number') return value(canonical(d))
    const expected = s.settings.currency!
    if (found && found !== expected) return misfit('other_currency', { found: currencySymbol(found), expected: currencySymbol(expected) })
    const places = s.settings.decimals ?? 2
    if (d.decimalPlaces() > places) return misfit('too_many_decimals', { currency: currencySymbol(expected) })
    return value(d.toFixed(places))
  }
}

const YES = new Set(['yes', 'y', '1', 'true'])
const NO = new Set(['no', 'n', '0', 'false'])

const yesNo: Reader = (cell) => {
  if (cell.kind === 'boolean') return value(cell.value)
  const t = cell.kind === 'text' ? cell.text.trim().toLowerCase() : cell.kind === 'number' ? String(cell.value) : null
  if (t !== null && YES.has(t)) return value(true)
  if (t !== null && NO.has(t)) return value(false)
  return misfit('not_yes_no')
}

/** An Excel date cell, or a date written as text read in the column's order. */
function wallClockOfCell(cell: SourceCell, order: DateOrder): { wallClock: string } | Draft {
  if (cell.kind === 'date') return { wallClock: cell.wallClock }
  if (cell.kind !== 'text') return misfit('not_a_date')
  const td = parseTextDate(cell.text)
  if (!td) return misfit('not_a_date')
  return wallClockOf(td, order) ?? misfit('wrong_date_order', { order })
}

const date: Reader = (cell, s) => {
  const w = wallClockOfCell(cell, s.reading.dateOrder)
  if ('kind' in w) return w
  if (!w.wallClock.endsWith('T00:00:00.000')) return misfit('not_a_date') // Q28: a time would be lost
  return value(w.wallClock.slice(0, 10))
}

/** A wall-clock time read in a time zone, as an ISO instant to the millisecond. */
export function instantIn(wallClock: string, timeZone: string): string {
  const [d, t] = wallClock.split('T')
  const [y, mo, da] = d.split('-').map(Number)
  const [h, mi, rest] = t.split(':')
  const [sec, ms] = rest.split('.')
  return new Date(new TZDate(y, mo - 1, da, Number(h), Number(mi), Number(sec), Number(ms ?? 0), timeZone).getTime()).toISOString()
}

const datetime: Reader = (cell, s) => {
  const w = wallClockOfCell(cell, s.reading.dateOrder)
  if ('kind' in w) return w
  return value(instantIn(w.wallClock, s.reading.timeZone))
}

const percent: Reader = (cell, s) => {
  const asFractions = s.reading.percentReading === 'fractions'
  if (cell.kind === 'number') {
    const d = fromExcel(cell.value)
    // an Excel percent cell holds the fraction (0.125 for 12.5%); a plain number is the percentage itself
    return value(canonical(cell.format.kind === 'percent' || asFractions ? d.times(100) : d))
  }
  if (cell.kind !== 'text') return misfit('not_a_percentage')
  const t = cell.text.trim()
  const withSign = t.endsWith('%')
  const parsed = parseNumberText(withSign ? t.slice(0, -1) : t)
  if (!parsed) return misfit('not_a_percentage')
  return value(canonical(!withSign && asFractions ? parsed.value.times(100) : parsed.value))
}

/** Options matched ignoring letter case; the option's own spelling is stored. */
function matchOption(options: string[], raw: string): string | undefined {
  const t = raw.trim()
  return options.find((o) => o === t) ?? options.find((o) => o.toLowerCase() === t.toLowerCase())
}

const singleChoice: Reader = (cell, s) => {
  const hit = matchOption(s.settings.options ?? [], shownText(cell))
  return hit === undefined ? misfit('not_an_option') : value(hit)
}

const multipleChoice: Reader = (cell, s) => {
  const parts = shownText(cell).split(',').map((p) => p.trim()).filter(Boolean)
  const hits = parts.map((p) => matchOption(s.settings.options ?? [], p))
  if (!parts.length || hits.some((h) => h === undefined)) return misfit('not_an_option')
  return value([...new Set(hits as string[])])
}

export const isEmail = (t: string) => EMAIL.test(t.trim())
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const email: Reader = (cell) => {
  const t = shownText(cell).trim()
  return EMAIL.test(t) ? value(t) : misfit('not_an_email')
}

export const isWebAddress = (t: string) => {
  const v = t.trim()
  if (/^https?:\/\//i.test(v)) { try { return new URL(v).hostname.includes('.') } catch { return false } }
  return DOMAIN.test(v)
}
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i
const url: Reader = (cell, s) => {
  const t = shownText(cell).trim()
  if (/^https?:\/\//i.test(t)) {
    try {
      const u = new URL(t)
      return u.hostname.includes('.') ? value(t) : misfit('not_a_web_address')
    } catch {
      return misfit('not_a_web_address')
    }
  }
  if (!DOMAIN.test(t)) return misfit('not_a_web_address')
  return s.reading.keepLinks ? value(t) : value(`https://${t}`, 'https')
}

const phone: Reader = (cell, s) => {
  const t = cell.kind === 'number' && Number.isInteger(cell.value) ? String(cell.value) : shownText(cell).trim()
  if (!looksLikePhone(t)) return misfit('not_a_phone')
  if (s.reading.keepPhones) return value(t)
  const tidy = tidyPhone(t, s.reading.phoneCountry)
  return value(tidy, tidy !== t ? 'phone' : undefined)
}

/** Key column first, then display column, ignoring letter case; never the internal number. */
const link: Reader = (cell, s) => {
  const index = s.links
  if (!index) throw new Error('A link column needs its linked table')
  const t = shownText(cell).trim().toLowerCase()
  const byKey = index.byKey.get(t) ?? []
  if (byKey.length === 1) return value(byKey[0])
  const byDisplay = byKey.length ? byKey : index.byDisplay.get(t) ?? []
  if (byDisplay.length === 1) return value(byDisplay[0])
  return misfit(byDisplay.length ? 'link_many' : 'link_no_match', { table: index.tableName })
}

const READERS: Partial<Record<ColumnType, Reader>> = {
  link,
  text, long_text: longText, whole_number: number('whole_number'), number: number('number'),
  currency: number('currency'), yes_no: yesNo, date, datetime, percent,
  single_choice: singleChoice, multiple_choice: multipleChoice, email, url, phone,
}

export function readOne(type: ColumnType, cell: SourceCell, s: Settled): Reading {
  if (cell.kind === 'blank') return { kind: 'blank' }
  const reader = READERS[type]
  if (!reader) throw new Error(`No reader for ${type} yet`)
  const r = cell.kind === 'error' ? misfit('excel_error') : cell.kind === 'no-saved-value' ? misfit('no_saved_value')
    // Postgres text can't hold a null character, whatever the column
    : cell.kind === 'text' && cell.text.includes('\u0000') ? misfit('bad_character')
    : reader(cell, s)
  return r.kind === 'misfit' ? { ...r, written: shownText(cell) } : r
}
