import type {
  ColumnType,
  DateOrder,
  KeepKind,
  PersonSettings,
  Reason,
  SourceCell,
  StoredValue,
} from '#shared/types'

export type { PersonSettings, SourceCell, StoredValue, Reason }

/** What Values needs to know about a column, existing or planned. */
export type ColumnShape = {
  id?: number
  name: string
  type: ColumnType
  required: boolean
  unique: boolean
  /** Set on an existing column; a new column takes them from its cells. */
  decimalPlaces?: number | null
  currency?: string | null
  options?: string[] | null
  linkTableId?: number | null
  /** How a date column shows its dates: a Luxon pattern from the cells' format (V8). */
  dateFormat?: string | null
}

export type PercentReading = 'percentages' | 'fractions'

/** Choices I made on the review for one column, replacing the defaults. */
export type ReadingOverrides = {
  decimalPlaces?: number
  currency?: string
  dateOrder?: DateOrder
  timeZone?: string
  phoneCountry?: string
  percentReading?: PercentReading
  keepAsWritten?: KeepKind[]
  timePrecision?: TimePrecision
}

/** How finely a Date & time column shows its times; seconds and milliseconds are always kept. */
export type TimePrecision = 'minute' | 'second' | 'millisecond'

export type NoteKind =
  | 'trimmed'
  | 'decimal_places'
  | 'currency'
  | 'time_zone'
  | 'date_order'
  | 'percent_reading'
  | 'links_completed'
  | 'phones_tidied'
  | 'phone_country'
  | 'merged_spellings'
  | 'time_precision'

/**
 * A default the app chose for this column, as the review shows it, with the
 * control that overrides it (spec rule: every default is shown and can be
 * overridden).
 */
export type Note = {
  kind: NoteKind
  text: string
  action?: { label: string; override: keyof ReadingOverrides; value?: unknown }
}

/** How one column reads its cells: every default decided, each shown as a note. */
export type ColumnReading = {
  decimalPlaces: number | null
  currency: string | null
  dateOrder: DateOrder
  timeZone: string
  phoneCountry: string
  percentReading: PercentReading
  keepAsWritten: KeepKind[]
  /** A new choice column's options, decided from its cells; null to use the column's own. */
  options: string[] | null
  /** A date column's display pattern, from its cells' format; null to use the column's own. */
  dateFormat: string | null
  notes: Note[]
}

export type TidyKind = 'trimmed' | 'https_added' | 'phone_tidied' | 'spelling_merged'

/**
 * A cell read into a column. A misfit carries the value as written in the
 * file (null for a blank cell), so a problem can quote it:
 * Rating: “n/a” isn't a whole number.
 */
export type CellRead =
  | { fits: true; value: StoredValue; tidied?: TidyKind }
  | { fits: false; reason: Reason; written?: string | null }

export const blank: CellRead = { fits: true, value: null }
export const misfit = (code: Reason['code'], params?: Reason['params']): CellRead => ({
  fits: false,
  reason: params ? { code, params } : { code },
})

/**
 * What a Link column matches against: the linked table's key and display
 * values, lowercased and trimmed, to record ids. Built by RecordStore's
 * link loader before reading; never holds record ids as text.
 */
export type LinkIndex = {
  tableName: string
  byKey: Map<string, number[]> | null
  byDisplay: Map<string, number[]> | null
  /** How each record shows: its display value, else its key (H7: samples are rows, not ids). */
  titles?: Map<number, string>
}
