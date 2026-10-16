/**
 * Types shared by the server and the browser. Plain data only.
 */

export const COLUMN_TYPES = [
  'text',
  'long_text',
  'whole_number',
  'number',
  'currency',
  'percent',
  'date',
  'date_time',
  'yes_no',
  'single_choice',
  'multiple_choice',
  'email',
  'url',
  'phone',
  'link',
] as const
export type ColumnType = (typeof COLUMN_TYPES)[number]

export const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  text: 'Text',
  long_text: 'Long text',
  whole_number: 'Whole number',
  number: 'Number',
  currency: 'Currency',
  percent: 'Percent',
  date: 'Date',
  date_time: 'Date & time',
  yes_no: 'Yes/No',
  single_choice: 'Single choice',
  multiple_choice: 'Multiple choice',
  email: 'Email',
  url: 'URL',
  phone: 'Phone',
  link: 'Link',
}

/** A cell as a file or a person gave it (design.md §2.1). Excel dates are numbers with a date format. */
export type SourceCell =
  | { kind: 'blank' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number; format: string; shown: string; date1904?: true }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'error'; shown: string }
  | { kind: 'no-saved-value' }

/**
 * A value as the app stores it:
 * - text-like types: the string;
 * - numbers: an exact decimal string, never a float ("12.345");
 * - Date: "YYYY-MM-DD"; Date & time: an ISO instant in UTC with milliseconds;
 * - Yes/No: a boolean; Multiple choice: the options' spellings; Link: a record id;
 * - blank: null.
 */
export type StoredValue = string | boolean | number | string[] | null

export type DateOrder = 'dmy' | 'mdy' | 'ymd'

/** What I can keep as written instead of the tidy-up the app does by default. */
export type KeepKind = 'spaces' | 'spellings' | 'links' | 'phones'

export type ReasonCode =
  | 'too_long'
  | 'has_decimals'
  | 'not_whole_number'
  | 'not_number'
  | 'too_many_decimals'
  | 'not_percentage'
  | 'not_date'
  | 'not_date_in_order'
  | 'not_yes_no'
  | 'not_option'
  | 'not_email'
  | 'not_url'
  | 'not_phone'
  | 'link_no_match'
  | 'link_many_matches'
  | 'no_saved_value'
  | 'excel_error'
  | 'other_currency'
  | 'blank'
  | 'repeated_in_file'
  | 'already_exists'
  | 'key_no_match'
  | 'unstorable_character'

export type Reason = { code: ReasonCode; params?: Record<string, string | number> }

/**
 * One problem cell of a row: the column (its name, and its id once the
 * column exists), the value as written (null when blank) and why.
 */
export type Problem = { column: string; columnId?: number; value: string | null; reason: Reason }

/** How a person reads dates, times and phone numbers: their profile, else their browser. */
export type PersonSettings = { timeZone: string; dateOrder: DateOrder; country: string }
