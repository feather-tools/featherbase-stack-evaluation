/**
 * decideReading: every default the app chooses for one column, decided from
 * its cells and my settings, each returned as a note the review shows with
 * its override (spec rule: a sensible default, shown and overridable).
 * Internal to Values; callers use main.ts.
 */
import type { SourceCell } from '#shared/types'
import { currencyByCode, currencySymbol } from '#shared/currencies'
import { ORDER_NAMES, plural } from '#shared/messages'
import { getCountryCallingCode, type CountryCode } from 'libphonenumber-js'
import type { ColumnReading, ColumnShape, Note, PersonSettings, ReadingOverrides } from './types.js'
import { currencyOf, isPlainPercentNumber } from './readers/numbers.js'
import { choiceParts } from './readers/choices.js'
import { parseFormat } from './number_format.js'
import { writtenDecimals } from './numbers_text.js'
import { decideTextDateOrder, hasTextDates } from './text_dates.js'
import { readerFor } from './registry.js'
import { datePattern, dateTimePattern, orderPattern, timePrecisionOf } from './date_format.js'

const COUNTRY_CURRENCY: Record<string, string> = { IN: 'INR', US: 'USD', GB: 'GBP', JP: 'JPY' }

/** The most common value; on a tie, the one `prefer` picks (else the first seen). */
function mostCommon<T>(values: T[], prefer: (a: T, b: T) => boolean = () => false): T | undefined {
  const counts = new Map<T, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best: T | undefined
  let bestCount = 0
  for (const [v, n] of counts) {
    if (n > bestCount || (n === bestCount && best !== undefined && prefer(v, best))) {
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

export function countryName(country: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? country
  } catch {
    return country
  }
}

function keepToggle(
  keep: ColumnReading['keepAsWritten'],
  what: ColumnReading['keepAsWritten'][number],
  labels: { keep: string; undo: string }
): Note['action'] {
  return keep.includes(what)
    ? { label: labels.undo, override: 'keepAsWritten', value: keep.filter((k) => k !== what) }
    : { label: labels.keep, override: 'keepAsWritten', value: [...keep, what] }
}

const texts = (cells: SourceCell[]) =>
  cells
    .filter((c): c is Extract<SourceCell, { kind: 'text' }> => c.kind === 'text')
    .map((c) => c.text.trim())

/**
 * The options of a new choice column: its distinct values (comma-separated
 * parts for Multiple choice), in first-seen order. Spellings that differ only
 * in letter case become one option with the most common spelling, unless I
 * keep them apart.
 */
function decideOptions(
  column: ColumnShape,
  cells: SourceCell[],
  keep: ColumnReading['keepAsWritten'],
  notes: Note[]
) {
  const keepApart = keep.includes('spellings')
  const values: string[] = []
  for (const text of texts(cells)) {
    if (!text) continue
    values.push(...(column.type === 'multiple_choice' ? choiceParts(text) : [text]))
  }
  const groups = new Map<string, string[]>()
  for (const value of values) {
    const key = keepApart ? value : value.toLowerCase()
    groups.set(key, [...(groups.get(key) ?? []), value])
  }
  const options: string[] = []
  for (const spellings of groups.values()) {
    const winner = mostCommon(spellings)!
    options.push(winner)
    const others = [...new Set(spellings)].filter((s) => s !== winner)
    if (others.length) {
      notes.push({
        kind: 'merged_spellings',
        text: `${[...others, winner].join(' and ')} merged as ${winner}`,
        action: keepToggle(keep, 'spellings', { keep: 'Keep them apart', undo: 'Merge them' }),
      })
    }
  }
  return options
}

export function decideReading(
  cells: SourceCell[],
  column: ColumnShape,
  me: PersonSettings,
  overrides: ReadingOverrides
): ColumnReading {
  const notes: Note[] = []
  const keep = overrides.keepAsWritten ?? []
  const isNew = column.id === undefined
  const reading: ColumnReading = {
    decimalPlaces: null,
    currency: null,
    dateOrder: overrides.dateOrder ?? me.dateOrder,
    timeZone: overrides.timeZone ?? me.timeZone,
    phoneCountry: overrides.phoneCountry ?? me.country,
    percentReading: overrides.percentReading ?? 'percentages',
    keepAsWritten: keep,
    options: null,
    dateFormat: null,
    notes,
  }

  switch (column.type) {
    case 'text': {
      const spaced = cells.filter(
        (c) => c.kind === 'text' && c.text.trim() !== '' && c.text !== c.text.trim()
      ).length
      if (spaced > 0) {
        const had =
          spaced === 1 ? '1 value had spaces around it' : `${spaced} values had spaces around them`
        notes.push({
          kind: 'trimmed',
          text: keep.includes('spaces') ? `${had}; kept` : `${had}; trimmed`,
          action: keepToggle(keep, 'spaces', { keep: 'Keep them', undo: 'Trim them' }),
        })
      }
      break
    }
    case 'currency': {
      const voted = mostCommon(cells.map(currencyOf).filter((c): c is string => c !== undefined))
      reading.currency =
        (isNew ? undefined : column.currency) ??
        overrides.currency ??
        voted ??
        COUNTRY_CURRENCY[me.country] ??
        'USD'
      if (isNew) {
        const symbol = currencySymbol(reading.currency)
        notes.push({
          kind: 'currency',
          text: overrides.currency || !voted ? symbol : `${symbol}, as most cells show`,
          action: { label: 'Change', override: 'currency' },
        })
      }
      break
    }
    case 'percent': {
      if (cells.some(isPlainPercentNumber)) {
        const fractions = reading.percentReading === 'fractions'
        notes.push({
          kind: 'percent_reading',
          text: fractions
            ? 'Plain numbers read as fractions (0.125 = 12.5%)'
            : 'Plain numbers read as percentages (12.5 = 12.5%)',
          action: {
            label: fractions ? 'Read as percentages' : 'Read as fractions',
            override: 'percentReading',
            value: fractions ? 'percentages' : 'fractions',
          },
        })
      }
      break
    }
    case 'date':
    case 'date_time': {
      const written = texts(cells)
      if (hasTextDates(written)) {
        reading.dateOrder = overrides.dateOrder ?? decideTextDateOrder(written, me.dateOrder).order
        notes.push({
          kind: 'date_order',
          text: `Dates read as ${ORDER_NAMES[reading.dateOrder]}`,
          action: { label: 'Change', override: 'dateOrder' },
        })
      }
      // V8: dates are shown as the cells show them, not in the viewer's order.
      const datePart = isNew
        ? (mostCommon(
            cells
              .map((c) =>
                c.kind === 'number'
                  ? datePattern(c.format)
                  : c.kind === 'text'
                    ? orderPattern(reading.dateOrder)
                    : null
              )
              .filter((p): p is string => p !== null)
          ) ?? null)
        : (column.dateFormat ?? null)
      reading.dateFormat = datePart
      if (column.type === 'date_time' && isNew) {
        // Times shown to the minute, second or millisecond, as most cells show.
        const voted = mostCommon(
          cells
            .filter((c) => c.kind === 'number')
            .map((c) => timePrecisionOf((c as { format: string }).format))
        )
        const precision = overrides.timePrecision ?? voted ?? 'minute'
        reading.dateFormat = dateTimePattern(datePart ?? orderPattern(reading.dateOrder), precision)
        notes.push({
          kind: 'time_precision',
          text:
            overrides.timePrecision || !voted
              ? `Shown to the ${precision}`
              : `Shown to the ${precision}, as most cells show`,
          action: { label: 'Change', override: 'timePrecision' },
        })
      }
      if (column.type === 'date_time') {
        notes.push({
          kind: 'time_zone',
          text: `Times read as ${timeZoneName(reading.timeZone)}`,
          action: { label: 'Change', override: 'timeZone' },
        })
      }
      break
    }
    case 'single_choice':
    case 'multiple_choice': {
      reading.options = isNew ? decideOptions(column, cells, keep, notes) : null
      break
    }
    case 'url': {
      const completed = countTidied(cells, column, reading, 'https_added')
      if (completed > 0 || keep.includes('links')) {
        notes.push({
          kind: 'links_completed',
          text: keep.includes('links')
            ? 'Links kept as written'
            : `https:// added to ${plural(completed, 'link', 'links')}`,
          action: keepToggle(keep, 'links', { keep: 'Keep as written', undo: 'Add https://' }),
        })
      }
      break
    }
    case 'phone': {
      const tidied = countTidied(cells, column, reading, 'phone_tidied')
      if (tidied > 0 || keep.includes('phones')) {
        notes.push({
          kind: 'phones_tidied',
          text: keep.includes('phones')
            ? 'Phone numbers kept as written'
            : `${plural(tidied, 'phone number', 'phone numbers')} tidied`,
          action: keepToggle(keep, 'phones', { keep: 'Keep as written', undo: 'Tidy them' }),
        })
      }
      const withoutCode = cells.some(
        (c) => (c.kind === 'text' && !c.text.trim().startsWith('+')) || c.kind === 'number'
      )
      if (withoutCode) {
        let code = ''
        try {
          code = ` (+${getCountryCallingCode(reading.phoneCountry as CountryCode)})`
        } catch {}
        notes.push({
          kind: 'phone_country',
          text: `Phones without a code read as ${countryName(reading.phoneCountry)}${code}`,
          action: { label: 'Change', override: 'phoneCountry' },
        })
      }
      break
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

  return reading
}

function countTidied(
  cells: SourceCell[],
  column: ColumnShape,
  reading: ColumnReading,
  kind: 'https_added' | 'phone_tidied'
): number {
  const reader = readerFor(column.type)
  let n = 0
  for (const cell of cells) {
    if (cell.kind === 'blank') continue
    const read = reader.read(cell, column, reading)
    if (read.fits && read.tidied === kind) n++
  }
  return n
}
