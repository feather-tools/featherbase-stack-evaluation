import type { ColumnNote } from './types'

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
  bad_character: "has a character that can't be stored",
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
/** Problems from the table's own rules. A row's value problems are said before these (Q31). */
export const RULE_CODES: ReadonlySet<ReasonCode> = new Set<ReasonCode>(['blank', 'repeated_in_file', 'already_exists', 'key_no_match'])

/** Sort order for problems: value problems first, then the table's rules (Q31). */
export const valueProblemsFirst = (a: { code: string }, b: { code: string }) =>
  Number(RULE_CODES.has(a.code as ReasonCode)) - Number(RULE_CODES.has(b.code as ReasonCode))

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
/** An upload over the 50 MB limit (Choose a file), said by the browser before uploading and by the server */
export const TOO_LARGE = 'This file is larger than 50 MB.'
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024
/** "1 row", "2 rows" */
export const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`
const rows = (count: number) => plural(count, 'row', 'rows')

export function fitCount(dontFit: number, total: number): string {
  return dontFit === 0 ? `all ${n(total)} fit` : `${n(dontFit)} of ${n(total)} don't fit`
}

export function previewCounts(c: { added: number; updated: number; unchanged: number; toFix: number }, newTable = true): string {
  if (c.toFix && !c.added && !c.updated && !c.unchanged)
    return newTable ? `No rows would be added; all ${n(c.toFix)} would go to Rows to fix.` : `No rows would be added or updated; all ${n(c.toFix)} would go to Rows to fix.`
  const parts: string[] = []
  if (c.added) parts.push(`${n(c.added)} will be added`)
  if (c.updated) parts.push(`${n(c.updated)} will be updated`)
  if (c.unchanged) parts.push(`${n(c.unchanged)} unchanged`)
  if (c.toFix) parts.push(`${n(c.toFix)} will go to Rows to fix`)
  return parts.join(' · ')
}

export function importButton(c: { added: number; updated: number; toFix: number }, newTable: boolean): string {
  const fits = c.added + c.updated
  if (fits === 0 && newTable) return `Create the table and send ${rows(c.toFix)} to Rows to fix`
  if (fits === 0) return `Send ${rows(c.toFix)} to Rows to fix` // Q9
  return `Import ${rows(fits)}`
}

export function summaryCounts(c: { added: number; updated: number; unchanged: number; sentToFix: number }): string {
  const parts: string[] = []
  // zero counts are left out; "0 added" only when nothing at all happened
  if (c.added || (!c.updated && !c.unchanged && !c.sentToFix)) parts.push(`${n(c.added)} added`)
  if (c.updated) parts.push(`${n(c.updated)} updated`)
  if (c.unchanged) parts.push(`${n(c.unchanged)} unchanged`)
  if (c.sentToFix) parts.push(`${n(c.sentToFix)} sent to Rows to fix`)
  return parts.join(' · ')
}

/** "Row 17: n/a", for the values of a column that don't fit. */
export const misfitLine = (row: number, value: string) => `Row ${row}: ${value}`

/** What the table's own rules will do to a column, shown on the review. */
export const RULE_NOTES = {
  blankRequired: (count: number) => `${n(count)} blank in a required column`,
  repeatedKey: (count: number) => plural(count, 'repeated key', 'repeated keys'),
  repeatedValue: (count: number) => plural(count, 'repeated value', 'repeated values'),
}

/** "Rows 1–2 above the header and 3 empty rows are not imported" */
export function leftOutText(aboveHeader: number, emptyRows: number): string | null {
  const parts: string[] = []
  if (aboveHeader === 1) parts.push('Row 1 above the header')
  else if (aboveHeader > 1) parts.push(`Rows 1–${aboveHeader} above the header`)
  if (emptyRows) parts.push(plural(emptyRows, 'empty row', 'empty rows'))
  if (!parts.length) return null
  const single = parts.length === 1 && (aboveHeader === 1 || (!aboveHeader && emptyRows === 1))
  return `${parts.join(' and ')} ${single ? 'is' : 'are'} not imported`
}

/** The table's tab: "Rows to fix (23)" */
export const rowsToFixTab = (open: number) => `Rows to fix (${n(open)})`

/** "Sam changed 3 rows since.", "Sam and Asha …", "Sam, Asha and 1 other …" (Q19) */
export function namesText(names: string[]): string {
  if (names.length <= 2) return names.join(' and ')
  const others = names.length - 2
  return `${names[0]}, ${names[1]} and ${others} ${others === 1 ? 'other' : 'others'}`
}

export const UNDO = {
  newTable: (table: string, count: number) => `This removes ${table} and its ${rows(count)}.`,
  addedRows: (count: number) => `This removes the ${rows(count)} this import added.`,
  updated: (count: number) => count === 1 ? "1 row was updated; undo can't restore its old values" : `${rows(count)} were updated; undo can't restore their old values`,
  othersChanged: (names: string[], rows: number) => `${namesText(names)} changed ${n(rows)} ${rows === 1 ? 'row' : 'rows'} since.`,
  othersChangedAdded: (names: string[], changed: number, added: number) => `${namesText(names)} changed ${n(changed)} of the ${n(added)} added rows since.`,
  links: (rows: number, table: string, trashed = false) => `${n(rows)} ${rows === 1 ? 'row' : 'rows'} of ${table}${trashed ? ' (in the trash)' : ''} ${rows === 1 ? 'links' : 'link'} to rows this import added.`, // Q27
}

/** "1 Oct 10:42" in the viewer's time zone, with the year when it isn't this year (Q20). */
export function whenText(at: Date | string, timeZone: string, now = new Date()): string {
  const d = new Date(at)
  const parts = (date: Date, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone, ...opts }).formatToParts(date)
  const get = (ps: Intl.DateTimeFormatPart[], t: string) => ps.find((p) => p.type === t)?.value ?? ''
  const p = parts(d, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const year = get(parts(now, { year: 'numeric' }), 'year') === get(p, 'year') ? '' : ` ${get(p, 'year')}`
  return `${get(p, 'day')} ${get(p, 'month')}${year} ${get(p, 'hour')}:${get(p, 'minute')}`
}

export const leftToFix = (open: number, sent: number) => `${n(open)} of ${n(sent)} left to fix`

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

const countryName = (code: string) => new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code

/** What the review says on a column, and the override it offers (policy P: shown, overridable). */
export function noteView(note: ColumnNote, callingCode?: (country: string) => string): { kind: ColumnNote['kind']; text: string; action?: string } {
  switch (note.kind) {
    case 'renamed': return { kind: note.kind, text: `Saved as “${note.as}”: another column is called ${note.other}.` }
    case 'trimmed': return { kind: note.kind, text: `${n(note.count)} values had spaces around them; trimmed`, action: 'Keep them' }
    case 'decimals': return { kind: note.kind, text: `${note.places} decimal places${note.chosen ? '' : ', as most cells show'}` }
    case 'currency': return { kind: note.kind, text: `${currencySymbol(note.currency)}${note.chosen ? '' : ', as most cells show'}` }
    case 'timeShownTo': return { kind: note.kind, text: `Shown to the ${note.to === 'minutes' ? 'minute' : note.to === 'seconds' ? 'second' : 'millisecond'}${note.chosen ? '' : ', as most cells show'}`, action: 'Change' }
    case 'timeZone': return { kind: note.kind, text: `Times read as ${timeZoneName(note.timeZone)}`, action: 'Change' }
    case 'percentReading': return note.reading === 'percentages'
      ? { kind: note.kind, text: 'Plain numbers read as percentages (12.5 = 12.5%)', action: 'Read as fractions' }
      : { kind: note.kind, text: 'Plain numbers read as fractions (0.125 = 12.5%)', action: 'Read as percentages' }
    case 'dateOrder': return { kind: note.kind, text: `Dates read as ${note.order}`, action: 'Change' }
    case 'merged': {
      const all = [...note.spellings, note.as]
      return { kind: note.kind, text: `${all.slice(0, -1).join(', ')} and ${note.as} merged as ${note.as}`, action: 'Keep them apart' }
    }
    case 'https': return { kind: note.kind, text: `https:// added to ${n(note.count)} links`, action: 'Keep as written' }
    case 'phones': return { kind: note.kind, text: `${n(note.count)} phone numbers tidied`, action: 'Keep as written' }
    case 'phoneCountry': return {
      kind: note.kind,
      text: `Phones without a code read as ${countryName(note.country)}${callingCode ? ` (+${callingCode(note.country)})` : ''}`,
      action: 'Change',
    }
  }
}

export const FILE_REFUSED = {
  'not-a-spreadsheet': "This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file.",
  'password-protected': 'This workbook is password-protected. Remove the password in Excel and upload it again.',
} as const

/** Updates can't be undone (Import the rows). */
export const updateWarning = (count: number) =>
  count === 1 ? "1 row will be updated. Undo can't restore its old values." : `${rows(count)} will be updated. Undo can't restore their old values.`
