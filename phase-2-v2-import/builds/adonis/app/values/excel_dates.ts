/**
 * Excel serial dates to calendar parts, to the millisecond (design.md §2.1).
 * SheetJS's own parser rounds to the second, which dropped milliseconds in an
 * earlier build, so this is hand-rolled.
 */
const DAY = 86_400_000

export type DateParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  millisecond: number
}

/**
 * The wall-clock date and time an Excel serial holds, rounded to the
 * millisecond (09:14:59.9999 is 09:15:00.000). Handles the 1900 leap-year bug
 * (serial 60 is the 29 February 1900 that never was) and the 1904 system.
 * Returns null for a serial that is no date.
 */
export function serialToParts(serial: number, date1904 = false): DateParts | null {
  if (!Number.isFinite(serial) || serial < 0) return null
  const total = Math.round(serial * DAY)
  const days = Math.floor(total / DAY)
  const msOfDay = total - days * DAY
  let base: number
  if (date1904) {
    base = Date.UTC(1904, 0, 1) + days * DAY
  } else {
    if (days === 60) return null
    base = (days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30)) + days * DAY
  }
  const at = new Date(base + msOfDay)
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth() + 1,
    day: at.getUTCDate(),
    hour: at.getUTCHours(),
    minute: at.getUTCMinutes(),
    second: at.getUTCSeconds(),
    millisecond: at.getUTCMilliseconds(),
  }
}

export function hasTime(parts: DateParts): boolean {
  return parts.hour + parts.minute + parts.second + parts.millisecond > 0
}

export function isoDate(parts: DateParts): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`
}
