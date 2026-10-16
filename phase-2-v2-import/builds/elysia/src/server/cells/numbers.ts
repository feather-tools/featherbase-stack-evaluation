// Exact decimals: Excel numbers are taken to 15 significant digits (as Excel shows them),
// then held exactly; text numbers are parsed as decimals, never through a float.
import Decimal from 'decimal.js'
import { SYMBOL_TO_CURRENCY } from '../spreadsheet/formats'

Decimal.set({ precision: 60, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -60, toExpPos: 60 })

export { Decimal }

export function fromExcel(value: number): Decimal {
  return new Decimal(value.toPrecision(15))
}

const NUMBER_TEXT = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][+-]?\d+)?$/

/** The number a text cell spells, with any currency symbol it carries. */
export function parseNumberText(raw: string, opts: { currency?: boolean } = {}): { value: Decimal; currency?: string } | null {
  let s = raw.trim()
  let currency: string | undefined
  if (opts.currency) {
    for (const sym of ['Rs.', 'Rs', '₹', '$', '€', '£', '¥']) {
      if (s.startsWith(sym)) { currency = SYMBOL_TO_CURRENCY[sym]; s = s.slice(sym.length).trim(); break }
      if (s.endsWith(sym)) { currency = SYMBOL_TO_CURRENCY[sym]; s = s.slice(0, -sym.length).trim(); break }
    }
  }
  if (!/\d/.test(s) || !NUMBER_TEXT.test(s)) return null
  return { value: new Decimal(s.replace(/,/g, '')), currency }
}

/** Canonical decimal string for storage: no exponent, no trailing noise. */
export const canonical = (d: Decimal) => d.toFixed()

/** A value made only of digits that starts with a zero: a code, never a number or a phone (Q6). */
export const isLeadingZeroCode = (s: string) => /^0\d+$/.test(s.trim())
