// Reading cell values (tables/reading-cell-values): how each column type reads a cell, and
// which type a new column is suggested as. Pure: no I/O (design.md §2.2).
import type { ColumnSettings, ColumnType, TimeShownTo } from '../../shared/types'
import type { FormatInfo } from '../spreadsheet'
import { isLeadingZeroCode } from './numbers'
import { hasCountryCode, looksLikePhone } from './phones'
import { isEmail, isWebAddress, readOne, shownText, type Settled } from './readers'
import { inferOrder, parseTextDate } from './textdates'
import type { ColumnNote, ColumnReading, ColumnRule, ReadContext, ReadingDefaults, SourceCell, Suggestion } from './types'

export type * from './types'
export { shownText } from './readers'

/** Read every cell of one column into it, settling the column's settings first. */
export function readColumn(cells: SourceCell[], rule: ColumnRule, ctx: ReadContext): ColumnReading {
  const { settled, notes } = settle(cells, rule, ctx.defaults)
  if (rule.type === 'link' && rule.settings.linkTableId !== undefined) settled.links = ctx.links?.[rule.settings.linkTableId]
  const values = cells.map((c) => readOne(rule.type, c, settled))
  const changed = (k: string) => values.filter((v) => v.kind === 'value' && v.changed === k).length
  if (rule.type === 'text' && changed('trimmed')) notes.unshift({ kind: 'trimmed', count: changed('trimmed') })
  if (rule.type === 'url' && changed('https')) notes.push({ kind: 'https', count: changed('https') })
  if (rule.type === 'phone' && changed('phone')) notes.push({ kind: 'phones', count: changed('phone') })
  return { values, settings: settled.settings, reading: settled.reading, notes }
}

function settle(cells: SourceCell[], rule: ColumnRule, defaults: ReadingDefaults): { settled: Settled; notes: ColumnNote[] } {
  const settings: ColumnSettings = { ...rule.settings }
  const notes: ColumnNote[] = []
  const texts = cells.flatMap((c) => (c.kind === 'text' ? [c.text] : []))
  const isDate = rule.type === 'date' || rule.type === 'datetime'
  // a column of dates written as text is read in one order, worked out from its values (D79)
  const textDates = isDate ? texts.map(parseTextDate).filter((d) => d !== null) : []
  const reading: Settled['reading'] = {
    ...rule.reading,
    timeZone: rule.reading.timeZone ?? defaults.timeZone,
    dateOrder: rule.reading.dateOrder ?? inferOrder(textDates) ?? defaults.dateOrder,
    ...(rule.type === 'phone' ? { phoneCountry: rule.reading.phoneCountry ?? defaults.country } : {}),
    ...(rule.type === 'percent' ? { percentReading: rule.reading.percentReading ?? 'percentages' } : {}),
  }
  if (isDate && textDates.length) notes.push({ kind: 'dateOrder', order: reading.dateOrder })
  if (rule.type === 'phone' && reading.phoneCountry && cells.some((c) => c.kind !== 'blank' && !hasCountryCode(shownText(c))))
    notes.push({ kind: 'phoneCountry', country: reading.phoneCountry })
  if (rule.type === 'percent' && cells.some((c) => (c.kind === 'number' && c.format.kind !== 'percent') || (c.kind === 'text' && !c.text.trim().endsWith('%'))))
    notes.push({ kind: 'percentReading', reading: reading.percentReading! })
  if ((rule.type === 'single_choice' || rule.type === 'multiple_choice') && rule.isNew && !settings.options) {
    const parts = cells.flatMap((c) => (c.kind === 'blank' ? [] : rule.type === 'multiple_choice' ? shownText(c).split(',') : [shownText(c)]))
      .map((p) => p.trim()).filter(Boolean)
    const { options, merged } = optionsFrom(parts, Boolean(reading.keepSpellingsApart))
    settings.options = options
    notes.push(...merged)
  }
  const formats = cells.flatMap((c) => (c.kind === 'number' || c.kind === 'date' ? [c.format] : []))

  if (rule.type === 'percent' && rule.isNew && settings.decimals === undefined)
    settings.decimals = mostCommon(formats.flatMap((f) => (f.kind === 'percent' ? [f.decimals] : f.kind === 'general' ? [null] : []))) ?? null
  if (rule.type === 'number' && rule.isNew) {
    // once I change a format, its note no longer says "as most cells show"
    const chosen = settings.decimals !== undefined && settings.decimals !== null
    if (!chosen) settings.decimals = mostCommon(formats.map(decimalsOf).filter((d) => d !== undefined)) ?? null
    if (settings.decimals !== null && settings.decimals !== undefined) notes.push({ kind: 'decimals', places: settings.decimals, ...(chosen ? { chosen } : {}) })
  }
  if (rule.type === 'currency') {
    const currencyFormats = formats.filter((f) => f.kind === 'currency')
    if (!settings.currency) {
      const found = mostCommon(currencyFormats.map((f) => f.currency))
      settings.currency = found ?? currencyForCountry(defaults.country)
      if (found && rule.isNew) notes.push({ kind: 'currency', currency: found })
    } else if (rule.isNew) notes.push({ kind: 'currency', currency: settings.currency, chosen: true })
    if (settings.decimals === undefined || settings.decimals === null)
      settings.decimals = mostCommon(currencyFormats.map((f) => f.decimals)) ?? 2
  }
  if (rule.type === 'datetime') {
    const chosen = Boolean(settings.timeShownTo)
    if (rule.isNew && !chosen)
      settings.timeShownTo = mostCommon(formats.flatMap((f) => (f.kind === 'datetime' ? [f.timeShownTo] : []))) ?? 'minutes'
    if (rule.isNew) notes.push({ kind: 'timeShownTo', to: settings.timeShownTo!, ...(chosen ? { chosen } : {}) })
    notes.push({ kind: 'timeZone', timeZone: reading.timeZone })
  }
  // a date is shown in the order its cells show it (decision 1f, V8); text dates as they were written
  if (isDate && rule.isNew && !settings.dateShownAs) {
    const shownAs = mostCommon(formats.flatMap((f) => ((f.kind === 'date' || f.kind === 'datetime') && f.order ? [f.order] : [])))
      ?? (textDates.length ? reading.dateOrder : undefined)
    if (shownAs) settings.dateShownAs = shownAs
  }
  if (rule.type === 'whole_number') settings.decimals = 0
  return { settled: { settings, reading }, notes }
}

/** Options for a new choice column: spellings that differ only in letter case become one, the most common (1j). */
function optionsFrom(parts: string[], keepApart: boolean): { options: string[]; merged: ColumnNote[] } {
  const groups = new Map<string, Map<string, number>>()
  for (const p of parts) {
    const k = keepApart ? p : p.toLowerCase()
    const g = groups.get(k) ?? new Map<string, number>()
    g.set(p, (g.get(p) ?? 0) + 1)
    groups.set(k, g)
  }
  const options: string[] = []
  const merged: ColumnNote[] = []
  for (const g of groups.values()) {
    const spellings = [...g.entries()].sort((a, b) => b[1] - a[1])
    options.push(spellings[0][0])
    if (spellings.length > 1) merged.push({ kind: 'merged', spellings: spellings.slice(1).map(([s]) => s), as: spellings[0][0] })
  }
  return { options, merged }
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

const textDate = (c: SourceCell) => (c.kind === 'text' ? parseTextDate(c.text) : null)
const isDateValue = (c: SourceCell) => c.kind === 'date' || textDate(c) !== null
const hasTime = (c: SourceCell) => (c.kind === 'date' ? c.hasTime : Boolean(textDate(c)?.time))
const phoneText = (c: SourceCell) => (c.kind === 'number' && Number.isInteger(c.value) ? String(c.value) : textOf(c))

/** The spec's ordered list, up to the choices, which are judged on the whole column. */
const CANDIDATES: Candidate[] = [
  { type: 'yes_no', why: 'Only yes and no values', fits: (c) => c.kind === 'boolean' || YES_NO.has(textOf(c).toLowerCase()) || (c.kind === 'number' && (c.value === 0 || c.value === 1)) },
  { type: 'percent', why: 'Percent cells', fits: (c) => c.kind === 'number' && c.format.kind === 'percent' },
  { type: 'currency', why: 'Currency cells', fits: (c) => c.kind === 'number' && c.format.kind === 'currency' },
  { type: 'phone', why: 'Phone numbers', fits: (c) => (c.kind === 'number' && c.format.kind !== 'percent' && c.format.kind !== 'currency' && !isCode(c) && looksLikePhone(phoneText(c))) || (c.kind === 'text' && looksLikePhone(c.text)) },
  { type: 'whole_number', why: 'Whole numbers', fits: (c) => isNumeric(c, true) },
  { type: 'number', why: 'Numbers', fits: (c) => isNumeric(c, false) },
  { type: 'datetime', why: 'Dates with times', fits: (c) => isDateValue(c) && hasTime(c) },
  { type: 'date', why: 'Dates', fits: isDateValue },
  { type: 'email', why: 'Email addresses', fits: (c) => c.kind === 'text' && isEmail(c.text) },
  { type: 'url', why: 'Web addresses', fits: (c) => c.kind === 'text' && isWebAddress(c.text) },
]

export function suggestColumn(cells: SourceCell[], _defaults: ReadingDefaults): Suggestion {
  const nonBlank = cells.filter((c) => c.kind !== 'blank')
  if (!nonBlank.length) return { type: 'text', why: 'All blank' }
  // formulas with no saved value and Excel errors don't count towards a choice
  const filled = nonBlank.filter((c) => c.kind !== 'no-saved-value' && c.kind !== 'error')
  if (!filled.length) return { type: 'text', why: 'No saved values' }
  for (const cand of CANDIDATES) {
    const fit = filled.filter(cand.fits).length
    if (fit / filled.length >= 0.9) return { type: cand.type, why: cand.why }
  }
  // more than half numbers: Whole number when at least 90% of them are whole, else Number
  const numbers = filled.filter((c) => isNumeric(c, false))
  if (numbers.length * 2 > filled.length)
    return numbers.filter((c) => isNumeric(c, true)).length >= numbers.length * 0.9
      ? { type: 'whole_number', why: 'Mostly whole numbers' } : { type: 'number', why: 'Mostly numbers' }
  const long = filled.find((c) => shownText(c).length > 255 || shownText(c).includes('\n'))
  // Long text instead of Text or a choice (Q5)
  if (long) return { type: 'long_text', why: 'Long or multi-line values' }
  const quarter = filled.length / 4
  const parts = filled.map((c) => shownText(c).split(',').map((p) => p.trim().toLowerCase()).filter(Boolean))
  const distinctParts = new Set(parts.flat()).size
  if (parts.some((p) => p.length >= 2) && distinctParts < quarter)
    return { type: 'multiple_choice', why: `${distinctParts} different values` }
  const distinct = new Set(filled.map((c) => shownText(c).trim().toLowerCase())).size
  if (distinct < quarter) return { type: 'single_choice', why: `${distinct} different values` }
  return { type: 'text', why: 'Text' }
}

export const TIME_SHOWN: TimeShownTo[] = ['minutes', 'seconds', 'milliseconds']
