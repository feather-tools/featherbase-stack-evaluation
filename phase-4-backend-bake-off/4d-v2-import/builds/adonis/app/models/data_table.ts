import { DataTableSchema } from '#database/schema'
import { belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import DataColumn from '#models/data_column'
import Module from '#models/module'

/** A table's metadata. Its rows live in the runtime table data.t_<id> (design.md §9). */
export default class DataTable extends DataTableSchema {
  @hasMany(() => DataColumn, { foreignKey: 'tableId' })
  declare columns: HasMany<typeof DataColumn>

  @belongsTo(() => Module, { foreignKey: 'moduleId' })
  declare module: BelongsTo<typeof Module>

  get physicalName() {
    return `t_${this.id}`
  }

  get inTrash() {
    return this.deletedAt !== null
  }
}
