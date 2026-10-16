import vine from '@vinejs/vine'
import {
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js'
import type { Reader } from './reader.js'
import { misfit, type CellRead } from '../types.js'
import type { SourceCell } from '#shared/types'
import { fromExcelNumber } from '../numbers_text.js'
import { hasLeadingZero } from './numbers.js'
import { parseFormat } from '../number_format.js'

function textOf(cell: SourceCell): string | null {
  if (cell.kind === 'text') return cell.text.trim()
  return null
}

/** Email: well-formed text, stored as written. */
export const email: Reader = {
  read(cell) {
    const text = textOf(cell)
    return text && vine.helpers.isEmail(text) ? { fits: true, value: text } : misfit('not_email')
  },
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i

/** URL: a web address; one missing https:// gets it, unless I keep links as written. */
export const url: Reader = {
  read(cell, _column, reading): CellRead {
    const text = textOf(cell)
    if (!text || /\s/.test(text)) return misfit('not_url')
    if (SCHEME.test(text))
      return vine.helpers.isURL(text) ? { fits: true, value: text } : misfit('not_url')
    if (!vine.helpers.isURL(`https://${text}`) || !text.includes('.')) return misfit('not_url')
    if (reading.keepAsWritten.includes('links')) return { fits: true, value: text }
    return { fits: true, value: `https://${text}`, tidied: 'https_added' }
  },
}

/** The text of a phone cell; a number cell holds its digits. */
function phoneText(cell: SourceCell): string | null {
  if (cell.kind === 'text') return cell.text.trim()
  if (cell.kind === 'number' && parseFormat(cell.format).kind !== 'date') {
    const n = fromExcelNumber(cell.value)
    return n.isInteger() && n.isPositive() ? n.toFixed(0) : null
  }
  return null
}

/** "7 to 15 digits with a +, space, dash or bracket, or 10 to 15 digits alone". */
export function isPhoneText(text: string): boolean {
  const digits = text.replace(/\D/g, '').length
  if (/^\d+$/.test(text)) return digits >= 10 && digits <= 15
  return /^\+?[\d\s\-().]+$/.test(text) && /[+\s\-()]/.test(text) && digits >= 7 && digits <= 15
}

/** The international layout: libphonenumber's when the number is valid for the country (Q10). */
export function tidyPhone(text: string, country: string): string {
  if (text.startsWith('+')) return text
  const parsed = parsePhoneNumberFromString(text, country as CountryCode)
  if (parsed?.isValid()) return parsed.formatInternational()
  let code: string
  try {
    code = getCountryCallingCode(country as CountryCode)
  } catch {
    return text
  }
  const groups = text.split(/[\s\-.()]+/).filter(Boolean)
  if (groups[0]?.startsWith('0')) groups[0] = groups[0].slice(1)
  return `+${code} ${groups.filter(Boolean).join(' ')}`
}

/** Phone: rewritten in international form with my country, unless kept as written. */
export const phone: Reader = {
  read(cell, _column, reading): CellRead {
    const text = phoneText(cell)
    if (!text || !isPhoneText(text)) return misfit('not_phone')
    if (reading.keepAsWritten.includes('phones')) return { fits: true, value: text }
    const tidied = tidyPhone(text, reading.phoneCountry)
    return tidied === text
      ? { fits: true, value: text }
      : { fits: true, value: tidied, tidied: 'phone_tidied' }
  },
  /** A value with a leading zero and only digits (00042) is never a phone. */
  looksLike(cell) {
    const text = phoneText(cell)
    // A code: digits only with a leading zero (00042), or a number cell shown that way.
    const code = cell.kind === 'number' ? hasLeadingZero(cell) : /^0\d*$/.test(text ?? '')
    if (!text || code) return false
    return isPhoneText(text)
  },
}
