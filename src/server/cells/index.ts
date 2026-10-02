// Reading cell values (tables/reading-cell-values): how each column type reads a cell, and
// which type a new column is suggested as. Pure: no I/O (design.md §2.2).
import type { ColumnSettings, ColumnType, TimeShownTo } from '../../shared/types'
import type { FormatInfo } from '../spreadsheet'
import { isLeadingZeroCode } from './numbers'
import { readOne, shownText, type Settled } from './readers'
import type { ColumnNote, ColumnReading, ColumnRule, ReadContext, ReadingDefaults, SourceCell, Suggestion } from './types'

export type * from './types'
export { shownText } from './readers'

/** Read every cell of one column into it, settling the column's settings first. */
export function readColumn(cells: SourceCell[], rule: ColumnRule, ctx: ReadContext): ColumnReading {
  const { settled, notes } = settle(cells, rule, ctx.defaults)
  const values = cells.map((c) => readOne(rule.type, c, settled))
  if (rule.type === 'text') {
    const trimmed = values.filter((v) => v.kind === 'value' && v.changed === 'trimmed').length
    if (trimmed) notes.unshift({ kind: 'trimmed', count: trimmed })
  }
  return { values, settings: settled.settings, reading: settled.reading, notes }
}

function settle(cells: SourceCell[], rule: ColumnRule, defaults: ReadingDefaults): { settled: Settled; notes: ColumnNote[] } {
  const settings: ColumnSettings = { ...rule.settings }
  const reading = { ...rule.reading, timeZone: rule.reading.timeZone ?? defaults.timeZone }
  const notes: ColumnNote[] = []
  const formats = cells.flatMap((c) => (c.kind === 'number' || c.kind === 'date' ? [c.format] : []))

  if (rule.type === 'number' && rule.isNew && settings.decimals === undefined) {
    settings.decimals = mostCommon(formats.map(decimalsOf).filter((d) => d !== undefined)) ?? null
    if (settings.decimals !== null) notes.push({ kind: 'decimals', places: settings.decimals })
  }
  if (rule.type === 'currency') {
    const currencyFormats = formats.filter((f) => f.kind === 'currency')
    if (!settings.currency) {
      const found = mostCommon(currencyFormats.map((f) => f.currency))
      settings.currency = found ?? currencyForCountry(defaults.country)
      if (found && rule.isNew) notes.push({ kind: 'currency', currency: found })
    }
    if (settings.decimals === undefined || settings.decimals === null)
      settings.decimals = mostCommon(currencyFormats.map((f) => f.decimals)) ?? 2
  }
  if (rule.type === 'datetime') {
    if (rule.isNew && !settings.timeShownTo)
      settings.timeShownTo = mostCommon(formats.flatMap((f) => (f.kind === 'datetime' ? [f.timeShownTo] : []))) ?? 'minutes'
    notes.push({ kind: 'timeZone', timeZone: reading.timeZone })
  }
  if (rule.type === 'whole_number') settings.decimals = 0
  return { settled: { settings, reading }, notes }
}

function decimalsOf(f: FormatInfo): number | null | undefined {
  if (f.kind === 'number' || f.kind === 'percent' || f.kind === 'currency') return f.decimals
  if (f.kind === 'general') return null
  return undefined
}

/** The most frequent value; ties go to the first seen. */
function mostCommon<T>(xs: T[]): T | undefined {
  const counts = new Map<T, number>()
  let best: T | undefined
  let bestN = 0
  for (const x of xs) {
    const c = (counts.get(x) ?? 0) + 1
    counts.set(x, c)
    if (c > bestN) { best = x; bestN = c }
  }
  return best
}

const COUNTRY_CURRENCY: Record<string, string> = { IN: 'INR', US: 'USD', GB: 'GBP', LK: 'LKR' }
const currencyForCountry = (country?: string) => (country && COUNTRY_CURRENCY[country]) || 'INR' // Q24

// ---- Type suggestion (How a type is suggested) ----

type Candidate = { type: ColumnType; fits: (c: SourceCell) => boolean; why: string }

const YES_NO = new Set(['yes', 'no', 'y', 'n', '1', '0', 'true', 'false'])
const textOf = (c: SourceCell) => (c.kind === 'text' ? c.text.trim() : '')
const isCode = (c: SourceCell) => isLeadingZeroCode(c.kind === 'number' ? c.shown : textOf(c))
const isNumeric = (c: SourceCell, whole: boolean) => {
  if (isCode(c)) return false
  if (c.kind === 'number') return c.format.kind !== 'currency' && c.format.kind !== 'percent' && (!whole || Number.isInteger(c.value))
  const t = textOf(c)
  return t !== '' && (whole ? /^[+-]?\d+$/ : /^[+-]?(\d+\.?\d*|\.\d+)$/).test(t)
}

/** The ordered list from the spec; later slices add Percent, Phone, Email, URL and the choices. */
const CANDIDATES: Candidate[] = [
  { type: 'yes_no', why: 'Only yes and no values', fits: (c) => c.kind === 'boolean' || YES_NO.has(textOf(c).toLowerCase()) || (c.kind === 'number' && (c.value === 0 || c.value === 1)) },
  { type: 'currency', why: 'Excel currency cells', fits: (c) => c.kind === 'number' && c.format.kind === 'currency' },
  { type: 'whole_number', why: 'Whole numbers', fits: (c) => isNumeric(c, true) },
  { type: 'number', why: 'Numbers', fits: (c) => isNumeric(c, false) },
  { type: 'datetime', why: 'Dates with times', fits: (c) => c.kind === 'date' && c.hasTime },
  { type: 'date', why: 'Dates', fits: (c) => c.kind === 'date' },
]

export function suggestColumn(cells: SourceCell[], _defaults: ReadingDefaults): Suggestion {
  const filled = cells.filter((c) => c.kind !== 'blank')
  const long = filled.find((c) => shownText(c).length > 255 || shownText(c).includes('\n'))
  if (filled.length) {
    for (const cand of CANDIDATES) {
      const fit = filled.filter(cand.fits).length
      if (fit / filled.length >= 0.9) return { type: cand.type, why: cand.why }
    }
  }
  if (long) return { type: 'long_text', why: shownText(long).includes('\n') ? 'A value has a line break' : 'A value is longer than 255 characters' }
  return { type: 'text', why: filled.some(isCode) ? 'Leading zeros, so Text' : 'Text' }
}

export const TIME_SHOWN: TimeShownTo[] = ['minutes', 'seconds', 'milliseconds']
