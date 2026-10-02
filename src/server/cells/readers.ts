// One reader per column type. Internal to cells/: callers use readColumn (index.ts).
import { TZDate } from '@date-fns/tz'
import type { ColumnSettings, ColumnType, Stored } from '../../shared/types'
import { currencySymbol, type ReasonCode } from '../../shared/wording'
import type { ReadingChoices, Reading, SourceCell } from './types'
import { canonical, fromExcel, parseNumberText } from './numbers'

export type Settled = { settings: ColumnSettings; reading: ReadingChoices & { timeZone: string } }
type Reader = (cell: SourceCell, s: Settled) => Reading | Draft

const value = (v: Stored, changed?: 'trimmed'): Reading => ({ kind: 'value', value: v, ...(changed ? { changed } : {}) })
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

const date: Reader = (cell) => {
  if (cell.kind !== 'date') return misfit('not_a_date')
  if (!cell.wallClock.endsWith('T00:00:00.000')) return misfit('not_a_date') // Q28: a time would be lost
  return value(cell.wallClock.slice(0, 10))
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
  if (cell.kind !== 'date') return misfit('not_a_date')
  return value(instantIn(cell.wallClock, s.reading.timeZone))
}

const READERS: Partial<Record<ColumnType, Reader>> = {
  text, long_text: longText, whole_number: number('whole_number'), number: number('number'),
  currency: number('currency'), yes_no: yesNo, date, datetime,
}

export function readOne(type: ColumnType, cell: SourceCell, s: Settled): Reading {
  if (cell.kind === 'blank') return { kind: 'blank' }
  const reader = READERS[type]
  if (!reader) throw new Error(`No reader for ${type} yet`)
  const r = cell.kind === 'error' ? misfit('excel_error') : cell.kind === 'no-saved-value' ? misfit('no_saved_value') : reader(cell, s)
  return r.kind === 'misfit' ? { ...r, written: shownText(cell) } : r
}
