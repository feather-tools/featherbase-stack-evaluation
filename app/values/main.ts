/**
 * Values: reading cell values (`tables/reading-cell-values`) and suggesting a
 * type (`How a type is suggested`). The interface is these three functions;
 * the readers behind them are internal (design.md §2.1).
 */
import type { ColumnType, SourceCell } from '#shared/types'
import { COLUMN_TYPE_LABELS } from '#shared/types'
import { currencyByCode, currencySymbol } from '#shared/currencies'
import { plural } from '#shared/messages'
import type {
  CellRead,
  ColumnReading,
  ColumnShape,
  Note,
  PersonSettings,
  ReadingOverrides,
} from './types.js'
import { blank, misfit } from './types.js'
import type { Reader } from './readers/reader.js'
import { longText, text } from './readers/text.js'
import { currency, currencyOf, number, wholeNumber } from './readers/numbers.js'
import { date, dateTime } from './readers/dates.js'
import { yesNo } from './readers/yes_no.js'
import { parseFormat } from './number_format.js'
import { fromExcelNumber, writtenDecimals } from './numbers_text.js'

const READERS: Partial<Record<ColumnType, Reader>> = {
  text,
  long_text: longText,
  whole_number: wholeNumber,
  number,
  currency,
  date,
  date_time: dateTime,
  yes_no: yesNo,
}

function readerFor(type: ColumnType): Reader {
  const reader = READERS[type]
  if (!reader) throw new Error(`No reader for column type ${type}`)
  return reader
}

function isBlank(cell: SourceCell, type: ColumnType): boolean {
  if (cell.kind === 'blank') return true
  return cell.kind === 'text' && type !== 'long_text' && cell.text.trim() === ''
}

/**
 * Read one cell into one column: whether it fits, and what is stored.
 * Blank cells fit (required columns are the table's rule, checked by
 * RecordStore). Error cells, formulas without a saved value and characters
 * Postgres can't hold never fit.
 */
export function readCell(cell: SourceCell, column: ColumnShape, reading: ColumnReading): CellRead {
  if (isBlank(cell, column.type)) return blank
  const read = readKnownCell(cell, column, reading)
  return read.fits ? read : { ...read, written: writtenText(cell) }
}

function readKnownCell(cell: SourceCell, column: ColumnShape, reading: ColumnReading): CellRead {
  if (cell.kind === 'error') return misfit('excel_error')
  if (cell.kind === 'no-saved-value') return misfit('no_saved_value')
  if (cell.kind === 'text' && cell.text.includes('\u0000')) return misfit('unstorable_character')
  return readerFor(column.type).read(cell, column, reading)
}

/**
 * A cell as people see it in the file: its text, the number it holds (the
 * shown text for a date), TRUE/FALSE, the error; null when there is no value.
 */
export function writtenText(cell: SourceCell): string | null {
  switch (cell.kind) {
    case 'blank':
    case 'no-saved-value':
      return null
    case 'text':
      return cell.text
    case 'number':
      return parseFormat(cell.format).kind === 'date'
        ? cell.shown
        : fromExcelNumber(cell.value).toString()
    case 'boolean':
      return cell.value ? 'TRUE' : 'FALSE'
    case 'error':
      return cell.shown
  }
}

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

/** The most common value, and the larger one on a tie. */
function mostCommon<T>(values: T[], larger: (a: T, b: T) => boolean): T | undefined {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | undefined
  let bestCount = 0
  for (const [v, n] of counts) {
    if (n > bestCount || (n === bestCount && best !== undefined && larger(v, best))) {
      best = v
      bestCount = n
    }
  }
  return best
}

/** Decimals each number cell shows: its format's, or as written for text. */
function shownDecimals(cells: SourceCell[]): number[] {
  const out: number[] = []
  for (const cell of cells) {
    if (cell.kind === 'number') {
      const f = parseFormat(cell.format)
      if (f.kind !== 'general' && f.kind !== 'date' && f.kind !== 'text' && f.decimals !== null) {
        out.push(f.decimals)
      }
    } else if (cell.kind === 'text' && /\d/.test(cell.text)) {
      out.push(writtenDecimals(cell.text))
    }
  }
  return out
}

const COUNTRY_CURRENCY: Record<string, string> = { IN: 'INR', US: 'USD', GB: 'GBP', JP: 'JPY' }

export function timeZoneName(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'long',
    }).formatToParts(new Date())
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? timeZone
  } catch {
    return timeZone
  }
}

/**
 * How a column reads its cells. Each default is decided here, from the cells
 * and my settings, and returned as a note the review shows with its
 * override. An existing column keeps its own decimal places and currency.
 */
export function decideReading(
  cells: SourceCell[],
  column: ColumnShape,
  me: PersonSettings,
  overrides: ReadingOverrides
): ColumnReading {
  const notes: Note[] = []
  const keepAsWritten = overrides.keepAsWritten ?? []
  const reading: ColumnReading = {
    decimalPlaces: null,
    currency: null,
    dateOrder: overrides.dateOrder ?? me.dateOrder,
    timeZone: overrides.timeZone ?? me.timeZone,
    phoneCountry: overrides.phoneCountry ?? me.country,
    percentReading: overrides.percentReading ?? 'percentages',
    keepAsWritten,
    notes,
  }
  const isNew = column.id === undefined

  if (column.type === 'text') {
    const spaced = cells.filter(
      (c) => c.kind === 'text' && c.text.trim() !== '' && c.text !== c.text.trim()
    ).length
    if (spaced > 0) {
      const kept = keepAsWritten.includes('spaces')
      const had =
        spaced === 1 ? '1 value had spaces around it' : `${spaced} values had spaces around them`
      notes.push({
        kind: 'trimmed',
        text: kept ? `${had}; kept` : `${had}; trimmed`,
        action: kept
          ? {
              label: 'Trim them',
              override: 'keepAsWritten',
              value: keepAsWritten.filter((k) => k !== 'spaces'),
            }
          : { label: 'Keep them', override: 'keepAsWritten', value: [...keepAsWritten, 'spaces'] },
      })
    }
  }

  if (column.type === 'currency') {
    const voted = mostCommon(
      cells.map(currencyOf).filter((c): c is string => c !== undefined),
      () => false
    )
    reading.currency =
      (isNew ? undefined : column.currency) ??
      overrides.currency ??
      voted ??
      COUNTRY_CURRENCY[me.country] ??
      'USD'
    if (isNew) {
      notes.push({
        kind: 'currency',
        text:
          overrides.currency || !voted
            ? `${currencySymbol(reading.currency)}`
            : `${currencySymbol(reading.currency)}, as most cells show`,
        action: { label: 'Change', override: 'currency' },
      })
    }
  }

  if (column.type === 'number' || column.type === 'currency' || column.type === 'percent') {
    const voted = mostCommon(shownDecimals(cells), (a, b) => a > b)
    const fallback =
      column.type === 'currency' ? (currencyByCode(reading.currency)?.code === 'JPY' ? 0 : 2) : null
    reading.decimalPlaces = isNew
      ? (overrides.decimalPlaces ?? voted ?? fallback)
      : (column.decimalPlaces ?? null)
    if (isNew && reading.decimalPlaces !== null) {
      const places = plural(reading.decimalPlaces, 'decimal place', 'decimal places')
      notes.push({
        kind: 'decimal_places',
        text:
          overrides.decimalPlaces !== undefined || voted === undefined
            ? places
            : `${places}, as most cells show`,
        action: { label: 'Change', override: 'decimalPlaces' },
      })
    }
  }

  if (column.type === 'date_time') {
    notes.push({
      kind: 'time_zone',
      text: `Times read as ${timeZoneName(reading.timeZone)}`,
      action: { label: 'Change', override: 'timeZone' },
    })
  }

  return reading
}
