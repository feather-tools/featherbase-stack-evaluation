import { BaseSchema } from '@adonisjs/lucid/schema'

/** The file column a new table's records show as (its display column), kept for the run. */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('imports', (table) => {
      table.integer('display_position').nullable()
    })
  }

  async down() {
    this.schema.alterTable('imports', (table) => {
      table.dropColumn('display_position')
    })
  }
}
