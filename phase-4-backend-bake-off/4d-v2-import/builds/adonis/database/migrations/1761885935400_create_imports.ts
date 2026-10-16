import { BaseSchema } from '@adonisjs/lucid/schema'

/** Import, Import column and Added record (data-model.md), plus run bookkeeping (design.md §10). */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('imports', (table) => {
      table.increments('id')
      table.integer('table_id').nullable().references('data_tables.id').onDelete('SET NULL')
      table.string('destination', 10).notNullable() // 'new' | 'existing'
      table.integer('module_id').notNullable().references('modules.id')
      table.string('table_name', 100).notNullable()
      table.boolean('created_table').notNullable().defaultTo(false)
      table.string('file_name', 255).notNullable()
      table.string('original_file_key', 255).notNullable()
      table.string('content_type', 255).nullable()
      table.bigInteger('file_size').notNullable()
      table.string('sheet', 255).nullable()
      table.integer('header_row').nullable()
      table.string('mode', 20).notNullable() // 'add' | 'update' | 'update_and_add'
      table.integer('match_column_id').nullable().references('data_columns.id')
      table.boolean('automations_off').notNullable().defaultTo(false)
      table.integer('added').notNullable().defaultTo(0)
      table.integer('updated').notNullable().defaultTo(0)
      table.integer('unchanged').notNullable().defaultTo(0)
      table.integer('sent_to_fix').notNullable().defaultTo(0)
      /** Rows that went to Rows to fix only because the table changed after the preview. */
      table.integer('more_to_fix').notNullable().defaultTo(0)
      table.string('status', 12).notNullable() // 'importing' | 'done' | 'interrupted' | 'undone'
      /** The person's settings at the time, so Run again reads the file the same way. */
      table.jsonb('person_settings').notNullable()
      table.jsonb('preview_counts').notNullable()
      table.jsonb('preview_failing_rows').notNullable()
      table.integer('total_rows').notNullable()
      table.integer('processed_rows').notNullable().defaultTo(0)
      table.text('progress_note').nullable()
      table.timestamp('progress_at', { useTz: true }).nullable()
      table.timestamp('started_at', { useTz: true }).nullable()
      table.text('stop_reason').nullable()
      table.integer('created_by').notNullable().references('users.id')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.integer('undone_by').nullable().references('users.id')
      table.timestamp('undone_at', { useTz: true }).nullable()
      table.timestamp('updated_at', { useTz: true }).nullable()
      table.index(['table_id'])
    })
    this.schema.raw(
      `ALTER TABLE imports ADD CONSTRAINT imports_status_check
         CHECK (status IN ('importing', 'done', 'interrupted', 'undone'))`
    )

    this.schema.createTable('import_columns', (table) => {
      table.increments('id')
      table.integer('import_id').notNullable().references('imports.id').onDelete('CASCADE')
      table.integer('position').notNullable()
      table.string('header', 255).notNullable()
      table.string('action', 10).notNullable() // 'mapped' | 'skipped' | 'added'
      table.integer('column_id').nullable().references('data_columns.id')
      table.string('name', 100).nullable()
      table.string('type', 20).nullable()
      table.boolean('required').notNullable().defaultTo(false)
      table.boolean('unique').notNullable().defaultTo(false)
      table.boolean('key').notNullable().defaultTo(false)
      table.integer('link_to_table_id').nullable().references('data_tables.id')
      table.integer('decimal_places').nullable()
      table.string('currency', 3).nullable()
      table.string('date_order', 3).nullable()
      table.string('time_zone', 64).nullable()
      table.string('phone_country', 2).nullable()
      table.string('percent_reading', 12).nullable() // 'percentages' | 'fractions'
      table.specificType('kept_as_written', 'text[]').notNullable().defaultTo('{}')
      table.unique(['import_id', 'position'])
    })

    this.schema.createTable('import_added_records', (table) => {
      table.bigIncrements('id')
      table.integer('import_id').notNullable().references('imports.id').onDelete('CASCADE')
      table.bigInteger('record_id').notNullable()
      table.unique(['import_id', 'record_id'])
    })
  }

  async down() {
    this.schema.dropTable('import_added_records')
    this.schema.dropTable('import_columns')
    this.schema.dropTable('imports')
  }
}
