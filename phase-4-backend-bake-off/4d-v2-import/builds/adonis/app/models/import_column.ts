import { ImportColumnSchema } from '#database/schema'
import type { ColumnType, DateOrder, KeepKind } from '#shared/types'
import type { PercentReading } from '#values/types'

/** What I chose for one file column, kept so "Run again" can repeat it. */
export default class ImportColumn extends ImportColumnSchema {
  declare action: 'mapped' | 'skipped' | 'added'
  declare type: ColumnType | null
  declare dateOrder: DateOrder | null
  declare percentReading: PercentReading | null
  declare keptAsWritten: KeepKind[]
}
