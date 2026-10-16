import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Change 04 (Projects and reliable editing).
 *
 * - projects, and todos.project_id: existing todos start without a project.
 *   ON DELETE RESTRICT: the database refuses to delete a project that still
 *   has todos.
 * - todos.version: optimistic locking; existing todos start at 1.
 * - todos.idempotency_key: the Idempotency-Key an add was sent with, so a
 *   retried add returns the todo the first one created.
 *
 * Only columns are added; no existing value changes.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('projects', (table) => {
      table.increments('id').notNullable()
      table.text('title').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })

    this.schema.alterTable('todos', (table) => {
      table.integer('project_id').nullable().references('projects.id').onDelete('RESTRICT')
      table.integer('version').notNullable().defaultTo(1)
      table.uuid('idempotency_key').nullable().unique()
      table.index(['project_id'])
    })
  }

  async down() {
    this.schema.alterTable('todos', (table) => {
      table.dropIndex(['project_id'])
      table.dropColumn('project_id')
      table.dropColumn('version')
      table.dropColumn('idempotency_key')
    })
    this.schema.dropTable('projects')
  }
}
