/**
 * The currencies the app recognises (spec question Q11), with the symbol
 * used in messages and display.
 */
export type Currency = { code: string; symbol: string; spellings: string[] }

export const CURRENCIES: Currency[] = [
  { code: 'INR', symbol: '₹', spellings: ['₹', 'Rs', 'Rs.', 'INR'] },
  { code: 'USD', symbol: '$', spellings: ['$', 'US$', 'USD'] },
  { code: 'EUR', symbol: '€', spellings: ['€', 'EUR'] },
  { code: 'GBP', symbol: '£', spellings: ['£', 'GBP'] },
  { code: 'JPY', symbol: '¥', spellings: ['¥', 'JPY'] },
]

export function currencyByCode(code: string | null | undefined): Currency | undefined {
  return CURRENCIES.find((c) => c.code === code)
}

/** The currency a written symbol or code stands for ("₹", "Rs", "$", "USD"). */
export function currencyBySpelling(spelling: string): Currency | undefined {
  const s = spelling.trim()
  return CURRENCIES.find((c) => c.spellings.some((x) => x.toLowerCase() === s.toLowerCase()))
}

export function currencySymbol(code: string | null | undefined): string {
  return currencyByCode(code)?.symbol ?? code ?? ''
}
