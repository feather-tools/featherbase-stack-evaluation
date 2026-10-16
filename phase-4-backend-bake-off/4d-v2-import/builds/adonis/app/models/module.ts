import { ModuleSchema } from '#database/schema'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import DataTable from '#models/data_table'

/** A module: a group of tables ("Purchasing", "Sales"). */
export default class Module extends ModuleSchema {
  @hasMany(() => DataTable, { foreignKey: 'moduleId' })
  declare tables: HasMany<typeof DataTable>
}
