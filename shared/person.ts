/**
 * A browser's own date order and country, from its locale. Used when a
 * person has no profile setting (proposal: "falling back to the browser's").
 */
import type { DateOrder } from './types.js'

export function browserDateOrder(locale: string): DateOrder {
  try {
    const parts = new Intl.DateTimeFormat(locale).formatToParts(new Date(2024, 10, 22))
    const order = parts
      .filter((p) => p.type === 'day' || p.type === 'month' || p.type === 'year')
      .map((p) => p.type[0])
      .join('')
    if (order === 'mdy') return 'mdy'
    if (order === 'ymd') return 'ymd'
    return 'dmy'
  } catch {
    return 'dmy'
  }
}

export function browserCountry(locale: string): string {
  try {
    return new Intl.Locale(locale).maximize().region ?? 'US'
  } catch {
    return 'US'
  }
}

/** A time zone the platform knows, by its current name; else null. */
export function validTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return canonicalTimeZone(timeZone)
  } catch {
    return null
  }
}

/**
 * Time zones by their current names. Browsers and ICU still list some
 * renamed zones by their old names (Asia/Calcutta); the app keeps the
 * current one (F9). Unknown names are returned as given.
 */
const RENAMED_ZONES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Dacca': 'Asia/Dhaka',
  'Asia/Thimbu': 'Asia/Thimphu',
  'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Godthab': 'America/Nuuk',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Enderbury': 'Pacific/Kanton',
}

export function canonicalTimeZone(timeZone: string): string {
  return RENAMED_ZONES[timeZone] ?? timeZone
}
