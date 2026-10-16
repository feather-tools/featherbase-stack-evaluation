/**
 * Dates written as text ("Dates written as text"): one order for the whole
 * column, worked out from its values; a value that doesn't fit that order
 * doesn't fit (it is never read the other way).
 */
import { DateTime } from 'luxon'
import type { DateOrder } from '#shared/types'
import type { DateParts } from './excel_dates.js'

const TEXT_DATE =
  /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/

type Pieces = { a: number; b: number; c: number; aDigits: number; time: number[] }

function pieces(text: string): Pieces | null {
  const m = text.trim().match(TEXT_DATE)
  if (!m) return null
  return {
    a: Number(m[1]),
    b: Number(m[2]),
    c: Number(m[3]),
    aDigits: m[1].length,
    time: [m[4], m[5], m[6], m[7]].map((t, i) =>
      t === undefined ? 0 : i === 3 ? Number(t.padEnd(3, '0')) : Number(t)
    ),
  }
}

function build(year: number, month: number, day: number, time: number[]): DateParts | null {
  const [hour, minute, second, millisecond] = time
  const parts = { year, month, day, hour, minute, second, millisecond }
  return DateTime.fromObject(parts, { zone: 'utc' }).isValid ? parts : null
}

/** A year written first (2021-02-11) is never ambiguous. */
function yearFirst(p: Pieces) {
  return p.aDigits === 4
}

/** The date a text spells in one order, or null. Years must have four digits. */
export function textDateIn(text: string, order: DateOrder): DateParts | null {
  const p = pieces(text)
  if (!p) return null
  if (yearFirst(p)) return build(p.a, p.b, p.c, p.time)
  if (p.c < 1000) return null
  if (order === 'mdy') return build(p.c, p.a, p.b, p.time)
  return build(p.c, p.b, p.a, p.time)
}

export function looksLikeTextDate(text: string): boolean {
  return textDateIn(text, 'dmy') !== null || textDateIn(text, 'mdy') !== null
}

/** The other day/month order, for the "isn't a date in <order> order" reason. */
export function fitsOtherOrder(text: string, order: DateOrder): boolean {
  const p = pieces(text)
  if (!p || yearFirst(p)) return false
  return textDateIn(text, order === 'mdy' ? 'dmy' : 'mdy') !== null
}

/**
 * The column's order: from the values that can only be read one way
 * (25/12 can only be day first); the order most of them fit when they
 * disagree; my own order when every value could be either.
 */
export function decideTextDateOrder(
  texts: string[],
  mine: DateOrder
): { order: DateOrder; fromValues: boolean } {
  const own: DateOrder = mine === 'mdy' ? 'mdy' : 'dmy'
  let dmy = 0
  let mdy = 0
  for (const text of texts) {
    const p = pieces(text)
    if (!p || yearFirst(p)) continue
    const asDmy = textDateIn(text, 'dmy') !== null
    const asMdy = textDateIn(text, 'mdy') !== null
    if (asDmy && !asMdy) dmy++
    if (asMdy && !asDmy) mdy++
  }
  if (dmy === 0 && mdy === 0) return { order: own, fromValues: false }
  if (dmy === mdy) return { order: own, fromValues: true }
  return { order: dmy > mdy ? 'dmy' : 'mdy', fromValues: true }
}

export function hasTextDates(texts: string[]): boolean {
  return texts.some((t) => pieces(t) !== null && !yearFirst(pieces(t)!))
}
