/**
 * The import wizard's data: the draft the browser keeps (only what I chose)
 * and the Review the server computes from it (design.md §2.3). Each wizard
 * step renders a slice of one Review.
 */
import type { ColumnType, DateOrder, KeepKind } from './types.js'

export const REVIEW_STEPS = ['file', 'header', 'destination', 'columns', 'preview'] as const
export type ReviewStep = (typeof REVIEW_STEPS)[number]

/** Where a file column goes in an existing table: a table column's id, a new column, or nowhere. */
export type MapTarget = number | 'add' | 'skip'

/** Add or update rows, for an existing table. */
export const IMPORT_MODES = ['add', 'update', 'update_and_add'] as const
export type ImportMode = (typeof IMPORT_MODES)[number]

/** My choices for one file column; anything left out is the default. */
export type ColumnOverride = {
  skip?: boolean
  /** For an existing table only. */
  mapTo?: MapTarget
  /** The table column's name as I saw it, so a column removed since can be named. */
  mapToName?: string
  name?: string
  type?: ColumnType
  required?: boolean
  unique?: boolean
  key?: boolean
  /** For type 'link': the table the column links to. */
  linkTableId?: number
  decimalPlaces?: number
  currency?: string
  dateOrder?: DateOrder
  timeZone?: string
  phoneCountry?: string
  percentReading?: 'percentages' | 'fractions'
  keepAsWritten?: KeepKind[]
  /** A Date & time column's times, to the minute, second or millisecond. */
  timePrecision?: 'minute' | 'second' | 'millisecond'
}

export type ImportDraft = {
  uploadId: string
  /** Monotonic; echoed in the Review so the page drops late replies [R6]. */
  revision: number
  /** The module the import was started from. */
  moduleId: number
  sheet?: string
  /** A spreadsheet row number, or null for "my file has no header row". */
  headerRow?: number | null
  destination?:
    { kind: 'new'; moduleId?: number; name?: string } | { kind: 'existing'; tableId: number }
  /** Keyed by file column position (1 for the first column). */
  columns?: Record<string, ColumnOverride>
  /** For a new table: the file column (by position) its records show as. */
  displayColumn?: number
  /** For an existing table: add or update rows, and the column rows match on. */
  mode?: ImportMode
  matchColumnId?: number
  browser: { timeZone: string; locale: string }
}

export type ReviewNote = {
  kind: string
  text: string
  action?: { label: string; override: string; value?: unknown }
}

export type ColumnReview = {
  position: number
  header: string
  skip: boolean
  /** For an existing table: where this file column goes. */
  mapTo?: MapTarget
  name: string
  type: ColumnType
  why: string
  samples: string[]
  /** "all 40 fit" or "2 of 40 don't fit". */
  fit: string
  misfitCount: number
  /** "Row 17: n/a", at most 100, with the number left out [O7]. */
  misfits: string[]
  moreMisfits: number
  notes: ReviewNote[]
  required: boolean
  unique: boolean
  key: boolean
  decimalPlaces: number | null
  currency: string | null
  timeZone: string
  dateOrder: DateOrder
  phoneCountry: string
  linkTableId: number | null
  /** The table's rules over this column: "2 blank in a required column", "1 repeated key". */
  counts: string[]
  /** Why the name differs from what I typed, when " (2)" was added. */
  nameNote: string | null
}

export type PreviewReview = {
  added: number
  updated: number
  unchanged: number
  toFix: number
  /** "40 will be added". */
  headline: string
  /** "Rating: isn't a whole number (2)". */
  groups: string[]
  /** "Rows 1–2 above the header and 3 empty rows are not imported" (Q9), when any are. */
  leftOut?: string
  /** More than 1,000 updates: the number I must type before the import starts. */
  confirmUpdates?: number
  /** "8 rows will be updated. Undo can't restore their old values.", when any are. */
  undoNote?: string
  /** "Import 40 rows". */
  button: string
}

export type Review = {
  revision: number
  step: ReviewStep
  file: { uploadId: string; fileName: string; format: 'xlsx' | 'xls' | 'csv' }
  /** `summary` is "6 rows", "no header row" or "empty". */
  sheets: { name: string; hidden: boolean; dataRows: number; summary: string }[]
  sheet: string
  /** Show the sheet step only when there is a choice. */
  askSheet: boolean
  /** The first 10 rows, as the file shows them. */
  firstRows: { rowNumber: number; cells: string[] }[]
  headerRow: number | null
  /** Things that stop the import; Import is disabled while there are any. */
  blockers: string[]
  modules: { id: number; name: string; canCreateTables: boolean }[]
  destination?:
    | { kind: 'new'; moduleId: number; moduleName: string; name: string }
    | { kind: 'existing'; tableId: number; tableName: string; moduleName: string }
  /** Existing tables matching at least half of the file's columns, ranked. */
  candidates: {
    id: number
    name: string
    moduleId: number
    moduleName: string
    matches: number
    total: number
  }[]
  /** Tables a column can link to: those I can view. */
  linkTargets: { id: number; name: string; moduleName: string }[]
  /** When the new table's name is taken: the table, and whether I may import into it instead. */
  nameTakenBy?: { id: number; name: string; canImportInto: boolean }
  columns?: ColumnReview[]
  /** For a new table: the column (file position) its records show as. */
  displayColumn?: number | null
  /** For an existing table: its columns, and those the file doesn't have. */
  table?: {
    columns: { id: number; name: string; type: ColumnType; required: boolean; key: boolean }[]
    /** "City": added rows get no City, and updated rows keep theirs. */
    missing: string[]
    /** "Add as a new column" needs the right to change the table's columns. */
    canAddColumns: boolean
  }
  /** For an existing table: add or update rows, and the column rows match on. */
  modes?: {
    offered: ImportMode[]
    mode: ImportMode
    /** The key column first, then the unique columns. */
    matchColumns: { id: number; name: string }[]
    matchColumnId: number | null
    /** The table has no key, so I'm asked which unique column to match on. */
    askMatch: boolean
  }
  preview?: PreviewReview
}
