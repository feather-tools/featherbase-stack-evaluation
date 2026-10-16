import { BaseSchema } from '@adonisjs/lucid/schema'

/** Row to fix (data-model.md): a row waiting in a table's Rows to fix. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('rows_to_fix', (table) => {
      table.bigIncrements('id')
      table.integer('table_id').notNullable().references('data_tables.id').onDelete('CASCADE')
      table.integer('import_id').notNullable().references('imports.id')
      table.integer('row_number').notNullable()
      /** Each file column's cell as in the file, by position (a SourceCell per column). */
      table.jsonb('original_cells').notNullable()
      /** The cells after any edits, by table column id (SourceCells); shown and exported. */
      table.jsonb('current_cells').notNullable()
      table.string('action', 10).notNullable() // 'add' | 'update'
      table.bigInteger('matched_record').nullable()
      /** Each problem: column, column id, value as written, reason. Rechecked and kept current [R4]. */
      table.jsonb('problems').notNullable()
      table.string('status', 10).notNullable().defaultTo('open') // open | added | updated | discarded
      table.bigInteger('record_id').nullable()
      table.integer('assigned_to').nullable().references('users.id')
      table.text('discarded_reason').nullable()
      table.integer('version').notNullable().defaultTo(1)
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['table_id', 'status'])
      table.index(['import_id'])
    })
    this.schema.raw(
      `ALTER TABLE rows_to_fix ADD CONSTRAINT rows_to_fix_status_check
         CHECK (status IN ('open', 'added', 'updated', 'discarded'))`
    )
  }

  async down() {
    this.schema.dropTable('rows_to_fix')
  }
}
