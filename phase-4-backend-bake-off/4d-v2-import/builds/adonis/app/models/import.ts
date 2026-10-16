import { ImportSchema } from '#database/schema'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { jsonColumn } from './json_column.js'
import ImportColumn from '#models/import_column'
import User from '#models/user'
import type { PersonSettings } from '#shared/types'

export type ImportStatus = 'importing' | 'done' | 'interrupted' | 'undone'
export type ImportMode = 'add' | 'update' | 'update_and_add'
export type PreviewCounts = { added: number; updated: number; unchanged: number; toFix: number }

/** One upload brought into one table; kept forever (data-model.md). */
export default class Import extends ImportSchema {
  declare status: ImportStatus
  declare mode: ImportMode
  declare destination: 'new' | 'existing'

  @jsonColumn()
  declare personSettings: PersonSettings

  @jsonColumn()
  declare previewCounts: PreviewCounts

  /** Spreadsheet row numbers that the preview sent to Rows to fix [R3]. */
  @jsonColumn()
  declare previewFailingRows: number[]

  @hasMany(() => ImportColumn, { foreignKey: 'importId' })
  declare columns: HasMany<typeof ImportColumn>

  @belongsTo(() => User, { foreignKey: 'createdBy' })
  declare creator: BelongsTo<typeof User>

  @belongsTo(() => User, { foreignKey: 'undoneBy' })
  declare undoer: BelongsTo<typeof User>
}
