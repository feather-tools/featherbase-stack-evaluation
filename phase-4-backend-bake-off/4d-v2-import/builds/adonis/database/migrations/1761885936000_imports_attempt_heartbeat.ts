import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A run's attempt number (Run again starts the next one) and its worker's
 * heartbeat: the run's writes, and its final statement, count only for the
 * current attempt while the import is still importing, and an import whose
 * worker has gone quiet is shown as stopped.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('imports', (table) => {
      table.integer('attempt').notNullable().defaultTo(1)
      table.timestamp('heartbeat_at', { useTz: true }).nullable()
    })
  }

  async down() {
    this.schema.alterTable('imports', (table) => {
      table.dropColumn('attempt')
      table.dropColumn('heartbeat_at')
    })
  }
}
