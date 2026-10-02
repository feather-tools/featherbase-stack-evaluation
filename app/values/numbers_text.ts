/**
 * Numbers in cells: an Excel number cell is cut to the 15 significant digits
 * Excel keeps; a text cell keeps exactly the digits it spells (design.md §2.1).
 */
import { Decimal } from '#shared/decimal'
import { currencyBySpelling } from '#shared/currencies'

/** An Excel number as the exact decimal Excel shows at full precision (0.1+0.2 is 0.3). */
export function fromExcelNumber(value: number): Decimal {
  return new Decimal(value.toPrecision(15))
}

const NUMBER_TEXT = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][+-]?\d+)?$/

/**
 * The number a text cell spells, or null. "1,200" and "-3.5" and "1e-400"
 * are numbers; "00042" is not (a code with a leading zero is never a number);
 * "twelve" is not.
 */
export function parseNumberText(raw: string): Decimal | null {
  const text = raw.trim()
  if (!text || !/\d/.test(text) || !NUMBER_TEXT.test(text)) return null
  const unsigned = text.replace(/^[+-]/, '')
  if (/^0\d/.test(unsigned)) return null
  return new Decimal(text.replaceAll(',', ''))
}

/** Digits written after the decimal point ("12.50" has 2). */
export function writtenDecimals(raw: string): number {
  const m = raw.trim().match(/\.(\d+)(?:[eE]|$)/)
  return m ? m[1].length : 0
}

/** "₹1,200.00", "Rs 1200", "1200 USD": the currency written with a number, if any, and the rest. */
export function splitCurrencyText(raw: string): { currency?: string; rest: string } {
  const text = raw.trim()
  const m = text.match(/^([^\d\s+\-.,]+)\s*(.*)$/) ?? text.match(/^(.*?)\s*([^\d\s.,]+)$/)
  if (!m) return { rest: text }
  const [symbol, rest] = /\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]]
  const currency = currencyBySpelling(symbol.replace(/\.$/, ''))
  return currency ? { currency: currency.code, rest } : { rest: text }
}
