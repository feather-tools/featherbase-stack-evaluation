import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Change 02 (Users): who created each todo and who last changed it. Both are
 * nullable, and nothing is back-filled: todos from before accounts keep
 * their title and done state and have no creator.
 */
export default class extends BaseSchema {
  protected tableName = 'todos'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.integer('created_by_id').nullable().references('users.id').onDelete('SET NULL')
      table.integer('last_changed_by_id').nullable().references('users.id').onDelete('SET NULL')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropColumn('created_by_id')
      table.dropColumn('last_changed_by_id')
    })
  }
}
