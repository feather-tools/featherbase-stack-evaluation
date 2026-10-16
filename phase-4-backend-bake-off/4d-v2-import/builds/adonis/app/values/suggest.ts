/**
 * suggestType: the first type in "How a type is suggested" that at least 90%
 * of a column's non-blank values fit, with the reason the review shows. A
 * column that is mostly numbers stays a number column (G1).
 * Internal to Values; callers use main.ts.
 */
import type { ColumnType, PersonSettings, SourceCell } from '#shared/types'
import { COLUMN_TYPE_LABELS } from '#shared/types'
import type { ColumnReading } from './types.js'
import { isBlank, readerFor } from './registry.js'
import { choiceParts } from './readers/choices.js'

/** The reading used to test fits while suggesting: my settings, nothing kept. */
function suggestionReading(me: PersonSettings): ColumnReading {
  return {
    decimalPlaces: null,
    currency: null,
    dateOrder: me.dateOrder,
    timeZone: me.timeZone,
    phoneCountry: me.country,
    percentReading: 'percentages',
    keepAsWritten: [],
    options: null,
    dateFormat: null,
    notes: [],
  }
}

/** Types whose fit is decided value by value, in the spec's order (1–10). */
const PER_VALUE: { type: ColumnType; why: string }[] = [
  { type: 'yes_no', why: 'Only yes and no values' },
  { type: 'percent', why: 'Percent cells' },
  { type: 'currency', why: 'Currency cells' },
  { type: 'phone', why: 'Phone numbers' },
  { type: 'whole_number', why: 'Whole numbers' },
  { type: 'number', why: 'Numbers' },
  { type: 'date_time', why: 'Dates with times' },
  { type: 'date', why: 'Dates' },
  { type: 'email', why: 'Email addresses' },
  { type: 'url', why: 'Web addresses' },
]

const FIT_SHARE = 0.9
const TEXT_LIMIT = 255

function looksLike(type: ColumnType, cell: SourceCell, reading: ColumnReading): boolean {
  const reader = readerFor(type)
  if (reader.looksLike) return reader.looksLike(cell, reading)
  return reader.read(cell, { name: '', type, required: false, unique: false }, reading).fits
}

function textOf(cell: SourceCell): string {
  if (cell.kind === 'text') return cell.text.trim()
  if (cell.kind === 'number') return cell.shown
  if (cell.kind === 'boolean') return cell.value ? 'TRUE' : 'FALSE'
  return ''
}

/** Distinct values, ignoring letter case (spellings that differ only in case become one option). */
function distinct(values: string[]): number {
  return new Set(values.map((v) => v.toLowerCase())).size
}

/** Types 11–13: decided over the whole column, not value by value. */
function textTypes(values: SourceCell[]): { type: ColumnType; why: string } {
  const texts = values.map(textOf)
  const limit = texts.length / 4
  const parts = texts.map(choiceParts)
  const distinctParts = distinct(parts.flat())
  if (parts.some((p) => p.length >= 2) && distinctParts < limit) {
    return {
      type: 'multiple_choice',
      why: `${distinctParts} different values, separated by commas`,
    }
  }
  const distinctValues = distinct(texts)
  if (distinctValues < limit)
    return { type: 'single_choice', why: `${distinctValues} different values` }
  return { type: 'text', why: COLUMN_TYPE_LABELS.text }
}

export function suggestType(
  cells: SourceCell[],
  me: PersonSettings = { timeZone: 'UTC', dateOrder: 'dmy', country: 'IN' }
): { type: ColumnType; why: string } {
  const values = cells.filter((c) => !isBlank(c, 'text'))
  if (values.length === 0) return { type: 'text', why: 'No values' }
  const reading = suggestionReading(me)
  for (const candidate of PER_VALUE) {
    const fitting = values.filter((c) => looksLike(candidate.type, c, reading)).length
    if (fitting >= FIT_SHARE * values.length) return candidate
  }
  // G1: a column that is mostly numbers is a number column whose other values
  // don't fit, never a choice its own numbers don't fit.
  const numbers = values.filter((c) => looksLike('number', c, reading))
  if (numbers.length > values.length / 2) {
    const whole = numbers.filter((c) => looksLike('whole_number', c, reading)).length
    return whole >= FIT_SHARE * numbers.length
      ? { type: 'whole_number', why: 'Mostly whole numbers' }
      : { type: 'number', why: 'Mostly numbers' }
  }
  // Formulas without a saved value and Excel errors say nothing about the type.
  const saved = values.filter((c) => c.kind !== 'no-saved-value' && c.kind !== 'error')
  if (saved.length === 0) return { type: 'text', why: 'No saved values' }
  const texts = saved.filter((c) => c.kind === 'text').map((c) => (c as { text: string }).text)
  if (texts.some((t) => t.length > TEXT_LIMIT)) {
    return { type: 'long_text', why: 'A value is longer than 255 characters' }
  }
  if (texts.some((t) => /[\r\n]/.test(t)))
    return { type: 'long_text', why: 'Values with line breaks' }
  return textTypes(saved)
}
