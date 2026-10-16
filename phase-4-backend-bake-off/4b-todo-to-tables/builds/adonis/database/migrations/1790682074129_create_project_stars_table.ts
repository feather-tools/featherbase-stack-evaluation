import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Change 06 (App layout): the projects each person starred, shown as tabs
 * in the order they were starred.
 *
 * One star per person per project (the primary key). Deleting a project or
 * a person removes their stars. Only a table is added; no existing value
 * changes.
 */
export default class extends BaseSchema {
  protected tableName = 'project_stars'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.integer('user_id').notNullable().references('users.id').onDelete('CASCADE')
      table.integer('project_id').notNullable().references('projects.id').onDelete('CASCADE')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary(['user_id', 'project_id'])
      table.index(['project_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
