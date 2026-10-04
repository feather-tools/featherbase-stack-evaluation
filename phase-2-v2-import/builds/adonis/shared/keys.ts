/**
 * normalizeKey [R11]: how key and unique values are compared, everywhere:
 * within a file ("is also in row 3"), against the table ("already exists"),
 * when matching rows to update, and in the database's unique index. Text-like
 * values ignore letter case and every whitespace character (Q2); numbers
 * compare by value. Links compare ignoring letter case only, so they don't
 * use this.
 */
import { Decimal } from './decimal.js'
import type { ColumnType, StoredValue } from './types.js'

const TEXT_LIKE = new Set<ColumnType>([
  'text',
  'long_text',
  'email',
  'url',
  'phone',
  'single_choice',
])
const NUMERIC = new Set<ColumnType>(['whole_number', 'number', 'currency', 'percent'])

/**
 * The whitespace JavaScript's \s matches, spelled out so the SQL index uses
 * exactly the same characters (Postgres's own \s is locale-dependent).
 */
const SPACES =
  '\\t\\n\\v\\f\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff'
const SPACE_RE = new RegExp(`[${SPACES}]`, 'g')

export function isTextLike(type: ColumnType) {
  return TEXT_LIKE.has(type)
}

export function normalizeKey(value: StoredValue, type: ColumnType): string | null {
  if (value === null || value === undefined || value === '') return null
  if (NUMERIC.has(type)) return new Decimal(String(value)).toString()
  if (TEXT_LIKE.has(type)) return String(value).replace(SPACE_RE, '').toLowerCase()
  if (Array.isArray(value)) return JSON.stringify(value)
  return String(value)
}

/** The SQL expression of a unique index on a column, matching normalizeKey. */
export function uniqueIndexExpression(quotedColumn: string, type: ColumnType): string {
  if (TEXT_LIKE.has(type)) return `lower(regexp_replace(${quotedColumn}, '[${SPACES}]', '', 'g'))`
  return quotedColumn
}
