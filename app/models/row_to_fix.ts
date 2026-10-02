import { RowsToFixSchema } from '#database/schema'
import { belongsTo } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import { jsonColumn } from './json_column.js'
import Import from '#models/import'
import type { Problem, SourceCell } from '#shared/types'

export type RowToFixStatus = 'open' | 'added' | 'updated' | 'discarded'

/** A row waiting in a table's Rows to fix (data-model.md). */
export default class RowToFix extends RowsToFixSchema {
  static table = 'rows_to_fix'

  declare id: number
  declare recordId: number | null
  declare matchedRecord: number | null
  declare status: RowToFixStatus
  declare action: 'add' | 'update'

  /** The file's cells by position, exactly as read. */
  @jsonColumn()
  declare originalCells: SourceCell[]

  /** The cells after edits, by table column id. */
  @jsonColumn()
  declare currentCells: Record<string, SourceCell>

  @jsonColumn()
  declare problems: Problem[]

  @belongsTo(() => Import, { foreignKey: 'importId' })
  declare import: BelongsTo<typeof Import>
}
