import { BaseSchema } from '@adonisjs/lucid/schema'

/** How a date column shows its dates: the cells' own format (V8, owner decision 1f). */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('data_columns', (table) => {
      table.string('date_format', 64).nullable()
    })
  }

  async down() {
    this.schema.alterTable('data_columns', (table) => {
      table.dropColumn('date_format')
    })
  }
}
