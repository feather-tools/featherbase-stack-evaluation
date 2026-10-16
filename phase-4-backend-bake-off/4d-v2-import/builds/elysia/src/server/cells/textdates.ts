// Dates written as text (D79): one order per column, worked out from the values, a value
// that doesn't fit that order doesn't fit. Internal to cells/.
import type { DateOrder } from '../../shared/types'

type Time = { h: number; mi: number; s: number; ms: number }
export type TextDate =
  | { kind: 'pair'; a: number; b: number; y: number; time?: Time } // a/b/yyyy: order decides
  | { kind: 'iso'; y: number; m: number; d: number; time?: Time } // yyyy-mm-dd: unambiguous

const PAIR = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/

const timeOf = (h?: string, mi?: string, s?: string, ms?: string): Time | undefined =>
  h === undefined ? undefined : { h: Number(h), mi: Number(mi), s: Number(s ?? 0), ms: Number((ms ?? '0').padEnd(3, '0')) }

export function parseTextDate(raw: string): TextDate | null {
  const t = raw.trim()
  let m = t.match(ISO)
  if (m) return { kind: 'iso', y: +m[1], m: +m[2], d: +m[3], time: timeOf(m[4], m[5], m[6], m[7]) }
  m = t.match(PAIR)
  if (m) return { kind: 'pair', a: +m[1], b: +m[2], y: +m[3], time: timeOf(m[4], m[5], m[6], m[7]) }
  return null
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const valid = (y: number, m: number, d: number, time?: Time) =>
  m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) &&
  (!time || (time.h < 24 && time.mi < 60 && time.s < 60))

/** Which orders a value could be read in. */
function fits(td: TextDate): DateOrder[] {
  if (td.kind === 'iso') return ['day/month', 'month/day']
  const out: DateOrder[] = []
  if (valid(td.y, td.b, td.a, td.time)) out.push('day/month')
  if (valid(td.y, td.a, td.b, td.time)) out.push('month/day')
  return out
}

/** The order most unambiguous values fit; null when every value could be either. */
export function inferOrder(dates: TextDate[]): DateOrder | null {
  let dm = 0
  let md = 0
  for (const td of dates) {
    if (td.kind !== 'pair') continue
    const f = fits(td)
    if (f.length === 1) f[0] === 'day/month' ? dm++ : md++
  }
  if (!dm && !md) return null
  return md > dm ? 'month/day' : 'day/month'
}

/** The wall-clock time a text date stands for in an order, or null when it doesn't fit it. */
export function wallClockOf(td: TextDate, order: DateOrder): { wallClock: string; hasTime: boolean } | null {
  const [y, m, d] = td.kind === 'iso' ? [td.y, td.m, td.d] : order === 'day/month' ? [td.y, td.b, td.a] : [td.y, td.a, td.b]
  if (!valid(y, m, d, td.time)) return null
  const t = td.time ?? { h: 0, mi: 0, s: 0, ms: 0 }
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return { wallClock: `${p(y, 4)}-${p(m)}-${p(d)}T${p(t.h)}:${p(t.mi)}:${p(t.s)}.${p(t.ms, 3)}`, hasTime: Boolean(td.time) }
}
