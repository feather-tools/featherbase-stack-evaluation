import { getCountries } from 'libphonenumber-js/min'
import { canonicalTimeZone } from '@shared/person'

function regionName(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Every country, by name, for choosing a phone country or my own. */
export const COUNTRIES: { code: string; name: string }[] = getCountries()
  .map((code) => ({ code, name: regionName(code) }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** Every time zone, by its current name (Asia/Kolkata, not Asia/Calcutta). */
export const TIME_ZONES: string[] = (() => {
  try {
    return [...new Set(Intl.supportedValuesOf('timeZone').map(canonicalTimeZone))].sort()
  } catch {
    return ['UTC']
  }
})()
