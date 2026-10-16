import type { ColumnSettings, ColumnType, DateOrder, Stored } from '../../shared/types'
import type { ReasonCode } from '../../shared/wording'
import type { SourceCell } from '../spreadsheet'

export type { SourceCell }

/** The person's own reading defaults: profile settings, else the browser's (design.md §2.2). */
export type ReadingDefaults = { timeZone: string; dateOrder: DateOrder; country?: string }

/** Per-column reading choices; every one is settled by readColumn and stored per import column. */
export type ReadingChoices = {
  keepSpaces?: boolean
  timeZone?: string
  dateOrder?: DateOrder
  phoneCountry?: string
  percentReading?: 'percentages' | 'fractions'
  keepLinks?: boolean
  keepPhones?: boolean
  keepSpellingsApart?: boolean
}

export type ColumnRule = {
  type: ColumnType
  /** a column the import will create: its settings are inferred from the cells unless given */
  isNew: boolean
  settings: ColumnSettings
  reading: ReadingChoices
}

/** What reading did to a value, counted by the review's notes. */
export type Change = 'trimmed' | 'https' | 'phone'

export type Misfit = { code: ReasonCode; params?: Record<string, string | number> }

export type Reading =
  | { kind: 'blank' }
  | { kind: 'value'; value: Stored; changed?: Change }
  /** written: the cell as the file shows it (or as typed), for "<column>: “<value>” <reason>" */
  | { kind: 'misfit'; misfit: Misfit; written: string }

export type { ColumnNote } from '../../shared/types'
import type { ColumnNote } from '../../shared/types'

export type ColumnReading = {
  values: Reading[]
  settings: ColumnSettings
  reading: ReadingChoices
  notes: ColumnNote[]
}

export type Suggestion = { type: ColumnType; why: string }

/** A linked table's records, by key column and by display column (lower case, trimmed). */
export type LinkIndex = { tableName: string; byKey: Map<string, number[]>; byDisplay: Map<string, number[]>; labelOf: Map<number, string> }

export type ReadContext = { defaults: ReadingDefaults; links?: Record<number, LinkIndex> }
