// Every sentence the spec quotes, in one place (design.md §2.8). Server and browser both
// render text through these functions; problems are stored structured, never as text.

export const REASONS = {
  too_long: 'is longer than 255 characters',
  has_decimals: 'has decimals',
  not_whole_number: "isn't a whole number",
  not_a_number: "isn't a number",
  too_many_decimals: 'has more decimals than {currency} allows',
  not_a_percentage: "isn't a percentage",
  not_a_date: "isn't a date",
  wrong_date_order: "isn't a date in {order} order",
  not_yes_no: "isn't yes or no",
  not_an_option: "isn't one of the options",
  not_an_email: "isn't an email address",
  not_a_web_address: "isn't a web address",
  not_a_phone: "isn't a phone number",
  link_no_match: 'matches no row in {table}',
  link_many: 'matches more than one row in {table}',
  no_saved_value: 'has no saved value',
  excel_error: 'is an Excel error',
  other_currency: 'is in {found}, not {expected}',
  blank: 'is blank',
  repeated_in_file: 'is also in row {row}',
  already_exists: 'already exists',
  key_no_match: 'matches no row in {table}',
} as const
export type ReasonCode = keyof typeof REASONS

export type Problem = {
  columnId: number | string
  column: string
  /** the value as written in the file, or as typed; absent when the cell is blank */
  value?: string
  code: ReasonCode
  params?: Record<string, string | number>
}

const fill = (template: string, params: Record<string, string | number> = {}) =>
  template.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`))

export function reasonText(code: ReasonCode, params?: Record<string, string | number>): string {
  return fill(REASONS[code], params)
}

/** "<column>: “<value>” <reason>", or "<column>: <reason>" when the cell is blank. */
export function problemText(p: Problem): string {
  const reason = reasonText(p.code, p.params)
  return p.value === undefined || p.value === '' ? `${p.column}: ${reason}` : `${p.column}: “${p.value}” ${reason}`
}

/** Several problems of one row, "; " between them. */
export function problemsText(ps: Problem[]): string {
  return ps.map(problemText).join('; ')
}

/** "<column>: <reason> (<count>)" for the preview. */
export function groupedReasonText(column: string, code: ReasonCode, params: Record<string, string | number> | undefined, count: number): string {
  return `${column}: ${reasonText(code, params)} (${count})`
}

export const n = (x: number) => x.toLocaleString('en-US')

export function fitCount(dontFit: number, total: number): string {
  return dontFit === 0 ? `all ${n(total)} fit` : `${n(dontFit)} of ${n(total)} don't fit`
}

export function previewCounts(c: { added: number; updated: number; unchanged: number; toFix: number }): string {
  const parts: string[] = []
  if (c.added) parts.push(`${n(c.added)} will be added`)
  if (c.updated) parts.push(`${n(c.updated)} will be updated`)
  if (c.unchanged) parts.push(`${n(c.unchanged)} unchanged`)
  if (c.toFix) parts.push(`${n(c.toFix)} will go to Rows to fix`)
  return parts.join(' · ')
}

export function importButton(c: { added: number; updated: number; toFix: number }, newTable: boolean): string {
  const fits = c.added + c.updated
  if (fits === 0 && newTable) return `Create the table and send ${n(c.toFix)} rows to Rows to fix`
  if (fits === 0) return `Send ${n(c.toFix)} rows to Rows to fix` // Q9
  return `Import ${n(fits)} rows`
}

export function summaryCounts(c: { added: number; updated: number; unchanged: number; sentToFix: number }): string {
  const parts: string[] = []
  if (c.added || (!c.updated && !c.sentToFix)) parts.push(`${n(c.added)} added`)
  if (c.updated) parts.push(`${n(c.updated)} updated`)
  if (c.unchanged) parts.push(`${n(c.unchanged)} unchanged`)
  if (c.sentToFix) parts.push(`${n(c.sentToFix)} sent to Rows to fix`)
  return parts.join(' · ')
}

export const progressText = (done: number, total: number) => `${n(done)} of ${n(total)} imported`

export const CURRENCY_SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', LKR: 'Rs' }
export const currencySymbol = (code: string) => CURRENCY_SYMBOL[code] ?? code

export function timeZoneName(timeZone: string): string {
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return 'UTC'
  const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'long' })
    .formatToParts(new Date(Date.UTC(2026, 0, 15)))
    .find((p) => p.type === 'timeZoneName')
  return part?.value ?? timeZone
}

/** The review's note sentences, keyed by note kind. */
export const NOTES = {
  trimmed: (count: number) => `${n(count)} values had spaces around them; trimmed`,
  decimals: (places: number) => `${places} decimal places, as most cells show`,
  currency: (code: string) => `${currencySymbol(code)}, as most cells show`,
  timeZone: (tz: string) => `Times read as ${timeZoneName(tz)}`,
}

export const FILE_REFUSED = {
  'not-a-spreadsheet': "This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file.",
  'password-protected': 'This workbook is password-protected. Remove the password in Excel and upload it again.',
} as const
