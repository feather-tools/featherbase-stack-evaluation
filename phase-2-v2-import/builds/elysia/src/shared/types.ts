// Types shared by the server and the browser. Plain data only.

export const COLUMN_TYPES = [
  'text', 'long_text', 'whole_number', 'number', 'currency', 'percent', 'yes_no', 'date', 'datetime',
  'single_choice', 'multiple_choice', 'email', 'url', 'phone', 'link',
] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

export const TYPE_LABEL: Record<ColumnType, string> = {
  text: 'Text', long_text: 'Long text', whole_number: 'Whole number', number: 'Number',
  currency: 'Currency', percent: 'Percent', yes_no: 'Yes/No', date: 'Date', datetime: 'Date & time',
  single_choice: 'Single choice', multiple_choice: 'Multiple choice', email: 'Email', url: 'URL',
  phone: 'Phone', link: 'Link',
}

export type DateOrder = 'day/month' | 'month/day'
/** How a column shows its dates: the order its cells' format shows them (decision 1f, V8). */
export type DateShownAs = DateOrder | 'year/month/day'
/** How far a Date & time column shows its time (Q15). */
export type TimeShownTo = 'minutes' | 'seconds' | 'milliseconds'

export type ColumnSettings = {
  /** null or absent: "as stored", shown like Excel's General (Q16) */
  decimals?: number | null
  /** ISO 4217 code, for Currency */
  currency?: string
  options?: string[]
  linkTableId?: number
  timeShownTo?: TimeShownTo
  /** for Date and Date & time: absent, the viewer's own order */
  dateShownAs?: DateShownAs
}

/** A stored value, in its canonical form per type (design.md §2.2). */
export type Stored = string | number | boolean | string[]

export type Viewer = { timeZone: string; dateOrder: DateOrder; country?: string }

export const RIGHTS = ['view', 'add', 'edit', 'change_columns', 'own'] as const
export type Right = (typeof RIGHTS)[number]

/** What the review says was done to a column, with the override it offers. */
export type ColumnNote =
  | { kind: 'trimmed'; count: number }
  | { kind: 'renamed'; as: string; other: string }
  | { kind: 'decimals'; places: number; chosen?: boolean }
  | { kind: 'currency'; currency: string; chosen?: boolean }
  | { kind: 'timeShownTo'; to: TimeShownTo; chosen?: boolean }
  | { kind: 'timeZone'; timeZone: string }
  | { kind: 'percentReading'; reading: 'percentages' | 'fractions' }
  | { kind: 'dateOrder'; order: DateOrder }
  | { kind: 'merged'; spellings: string[]; as: string }
  | { kind: 'https'; count: number }
  | { kind: 'phones'; count: number }
  | { kind: 'phoneCountry'; country: string }

