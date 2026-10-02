// Phone numbers: the spec's fit rule, tidied into international form (Q7). Internal to cells/.
import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max'

const ALLOWED = /^\+?[\d\s\-().]+$/

/** 7 to 15 digits with a +, space, dash or bracket, or 10 to 15 digits alone. */
export function looksLikePhone(raw: string): boolean {
  const t = raw.trim()
  if (!ALLOWED.test(t)) return false
  const digits = t.replace(/\D/g, '')
  const punctuated = /[+\s\-().]/.test(t)
  if (!punctuated && /^0\d+$/.test(t)) return false // a code like 00042, never a phone (Q6)
  return punctuated ? digits.length >= 7 && digits.length <= 15 : digits.length >= 10 && digits.length <= 15
}

/** Whether a value carries its own country code. */
export const hasCountryCode = (raw: string) => raw.trim().startsWith('+')

/**
 * International form. libphonenumber's layout when the number is valid for its country;
 * otherwise "+<code> " and the written digits, the trunk 0 dropped, separators as single spaces.
 */
export function tidyPhone(raw: string, country: string | undefined): string {
  const t = raw.trim()
  const parsed = parsePhoneNumberFromString(t, country as CountryCode | undefined)
  if (parsed?.isValid()) return parsed.formatInternational()
  if (hasCountryCode(t)) return t.replace(/[\s\-().]+/g, ' ').trim()
  if (!country) return t
  const written = t.replace(/^0/, '').replace(/[\s\-().]+/g, ' ').trim()
  return `+${getCountryCallingCode(country as CountryCode)} ${written}`
}

export const callingCode = (country: string) => getCountryCallingCode(country as CountryCode)
