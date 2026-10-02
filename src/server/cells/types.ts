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

export type Misfit = { code: ReasonCode; params?: Record<string, string | number> }

export type Reading =
  | { kind: 'blank' }
  | { kind: 'value'; value: Stored; changed?: 'trimmed' }
  /** written: the cell as the file shows it (or as typed), for "<column>: “<value>” <reason>" */
  | { kind: 'misfit'; misfit: Misfit; written: string }

/** What the review says was done to a column, with the override it offers. */
export type ColumnNote =
  | { kind: 'trimmed'; count: number }
  | { kind: 'decimals'; places: number }
  | { kind: 'currency'; currency: string }
  | { kind: 'timeZone'; timeZone: string }

export type ColumnReading = {
  values: Reading[]
  settings: ColumnSettings
  reading: ReadingChoices
  notes: ColumnNote[]
}

export type Suggestion = { type: ColumnType; why: string }

export type ReadContext = { defaults: ReadingDefaults }
