import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Change 03 (Priority): low, normal or high. Adding the column with a
 * default makes every existing todo normal in one statement and changes
 * nothing else about it (title, done state, creator, timestamps, order).
 */
export default class extends BaseSchema {
  protected tableName = 'todos'

  async up() {
    this.schema.alterTable(this.tableName, (table) => {
      table.text('priority').notNullable().defaultTo('normal')
      table.check("priority in ('low', 'normal', 'high')", [], 'todos_priority_check')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (table) => {
      table.dropChecks('todos_priority_check')
      table.dropColumn('priority')
    })
  }
}
