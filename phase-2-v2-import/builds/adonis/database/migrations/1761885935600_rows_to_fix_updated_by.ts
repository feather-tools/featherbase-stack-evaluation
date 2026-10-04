import { BaseSchema } from '@adonisjs/lucid/schema'

/** Who last changed a waiting row, so a stale editor can be told (Q14, [R5]). */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('rows_to_fix', (table) => {
      table.integer('updated_by').nullable().references('users.id')
    })
  }

  async down() {
    this.schema.alterTable('rows_to_fix', (table) => {
      table.dropColumn('updated_by')
    })
  }
}
