/**
 * My time zone, date order and country: my profile settings, else my
 * browser's (proposal: "falling back to the browser's").
 */
import type User from '#models/user'
import type { PersonSettings } from '#shared/types'
import { browserCountry, browserDateOrder, validTimeZone } from '#shared/person'

export function personSettings(
  user: User,
  browser: { timeZone?: string; locale?: string }
): PersonSettings {
  const locale = browser.locale || 'en-US'
  return {
    timeZone: validTimeZone(user.timeZone) ?? validTimeZone(browser.timeZone) ?? 'UTC',
    dateOrder: user.dateOrder ?? browserDateOrder(locale),
    country: user.country ?? browserCountry(locale),
  }
}
