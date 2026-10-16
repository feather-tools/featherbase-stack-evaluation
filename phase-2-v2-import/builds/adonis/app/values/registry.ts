/**
 * The readers, one per column type (design.md §2.1). Internal to Values.
 */
import type { ColumnType, SourceCell } from '#shared/types'
import type { Reader } from './readers/reader.js'
import { longText, text } from './readers/text.js'
import { currency, number, percent, wholeNumber } from './readers/numbers.js'
import { date, dateTime } from './readers/dates.js'
import { yesNo } from './readers/yes_no.js'
import { multipleChoice, singleChoice } from './readers/choices.js'
import { email, phone, url } from './readers/contacts.js'
import { link } from './readers/link.js'

const READERS: Partial<Record<ColumnType, Reader>> = {
  text,
  long_text: longText,
  whole_number: wholeNumber,
  number,
  currency,
  percent,
  date,
  date_time: dateTime,
  yes_no: yesNo,
  single_choice: singleChoice,
  multiple_choice: multipleChoice,
  email,
  url,
  phone,
  link,
}

export function readerFor(type: ColumnType): Reader {
  const reader = READERS[type]
  if (!reader) throw new Error(`No reader for column type ${type}`)
  return reader
}

/** Blank cells, and text that is only spaces (except in Long text, which keeps it). */
export function isBlank(cell: SourceCell, type: ColumnType): boolean {
  if (cell.kind === 'blank') return true
  return cell.kind === 'text' && type !== 'long_text' && cell.text.trim() === ''
}
