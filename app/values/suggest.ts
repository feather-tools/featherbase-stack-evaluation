/**
 * suggestType: the first type in "How a type is suggested" that at least 90%
 * of a column's non-blank values fit, with the reason the review shows.
 * Internal to Values; callers use main.ts.
 */
import type { ColumnType, PersonSettings, SourceCell } from '#shared/types'
import { COLUMN_TYPE_LABELS } from '#shared/types'
import type { ColumnReading } from './types.js'
import { isBlank, readerFor } from './registry.js'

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
    notes: [],
  }
}

/** The suggestion order of "How a type is suggested", for the types built so far. */
const SUGGESTION_ORDER: { type: ColumnType; why: string }[] = [
  { type: 'yes_no', why: 'Only yes and no values' },
  { type: 'currency', why: 'Currency cells' },
  { type: 'whole_number', why: 'Whole numbers' },
  { type: 'number', why: 'Numbers' },
  { type: 'date_time', why: 'Dates with times' },
  { type: 'date', why: 'Dates' },
]

const FIT_SHARE = 0.9

function looksLike(type: ColumnType, cell: SourceCell, reading: ColumnReading): boolean {
  const reader = readerFor(type)
  if (reader.looksLike) return reader.looksLike(cell, reading)
  return reader.read(cell, { name: '', type, required: false, unique: false }, reading).fits
}

/**
 * The first type in the suggestion list that at least 90% of the column's
 * non-blank values fit, with the reason the review shows.
 */
export function suggestType(
  cells: SourceCell[],
  me: PersonSettings = { timeZone: 'UTC', dateOrder: 'dmy', country: 'IN' }
): { type: ColumnType; why: string } {
  const values = cells.filter((c) => !isBlank(c, 'text'))
  if (values.length === 0) return { type: 'text', why: 'No values' }
  const reading = suggestionReading(me)
  for (const candidate of SUGGESTION_ORDER) {
    const fitting = values.filter((c) => looksLike(candidate.type, c, reading)).length
    if (fitting >= FIT_SHARE * values.length) return candidate
  }
  return { type: 'text', why: COLUMN_TYPE_LABELS.text }
}
