import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Modules, tables and columns: the metadata of the tables people create.
 * The tables themselves live in the "data" schema (design.md §9).
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw('CREATE SCHEMA IF NOT EXISTS data')

    this.schema.createTable('modules', (table) => {
      table.increments('id')
      table.string('name', 100).notNullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
    this.schema.raw('CREATE UNIQUE INDEX modules_name_unique ON modules (lower(name))')

    this.schema.createTable('module_grants', (table) => {
      table.increments('id')
      table.integer('module_id').notNullable().references('modules.id').onDelete('CASCADE')
      table.integer('user_id').notNullable().references('users.id').onDelete('CASCADE')
      table.boolean('can_create_tables').notNullable().defaultTo(false)
      table.unique(['module_id', 'user_id'])
    })

    this.schema.createTable('data_tables', (table) => {
      table.increments('id')
      table.integer('module_id').notNullable().references('modules.id')
      table.string('name', 100).notNullable()
      table.integer('owner_id').notNullable().references('users.id')
      table.integer('key_column_id').nullable()
      table.integer('display_column_id').nullable()
      table.integer('schema_version').notNullable().defaultTo(1)
      table.timestamp('deleted_at', { useTz: true }).nullable()
      table.integer('deleted_by').nullable().references('users.id')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
    this.schema.raw(
      'CREATE UNIQUE INDEX data_tables_name_unique ON data_tables (module_id, lower(name)) WHERE deleted_at IS NULL'
    )

    this.schema.createTable('data_columns', (table) => {
      table.increments('id')
      table.integer('table_id').notNullable().references('data_tables.id').onDelete('CASCADE')
      table.integer('position').notNullable()
      table.string('name', 100).notNullable()
      table.string('type', 20).notNullable()
      table.boolean('required').notNullable().defaultTo(false)
      table.boolean('unique').notNullable().defaultTo(false)
      table.jsonb('default_value').nullable()
      table.integer('decimal_places').nullable()
      table.string('currency', 3).nullable()
      table.jsonb('options').nullable()
      table.integer('link_table_id').nullable().references('data_tables.id')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
    this.schema.raw(
      `ALTER TABLE data_columns ADD CONSTRAINT data_columns_type_check CHECK (type IN (
        'text', 'long_text', 'whole_number', 'number', 'currency', 'percent', 'date', 'date_time',
        'yes_no', 'single_choice', 'multiple_choice', 'email', 'url', 'phone', 'link'))`
    )
    this.schema.raw(
      'CREATE UNIQUE INDEX data_columns_name_unique ON data_columns (table_id, lower(name))'
    )
    this.schema.raw(
      `ALTER TABLE data_tables
         ADD CONSTRAINT data_tables_key_column_fk FOREIGN KEY (key_column_id) REFERENCES data_columns(id),
         ADD CONSTRAINT data_tables_display_column_fk FOREIGN KEY (display_column_id) REFERENCES data_columns(id)`
    )

    this.schema.createTable('table_grants', (table) => {
      table.increments('id')
      table.integer('table_id').notNullable().references('data_tables.id').onDelete('CASCADE')
      table.integer('user_id').notNullable().references('users.id').onDelete('CASCADE')
      table.boolean('can_view').notNullable().defaultTo(true)
      table.boolean('can_add').notNullable().defaultTo(false)
      table.boolean('can_edit').notNullable().defaultTo(false)
      table.boolean('can_change_columns').notNullable().defaultTo(false)
      table.boolean('is_owner').notNullable().defaultTo(false)
      table.unique(['table_id', 'user_id'])
    })

    this.schema.createTable('record_history', (table) => {
      table.bigIncrements('id')
      table.integer('table_id').notNullable().references('data_tables.id')
      table.bigInteger('record_id').notNullable()
      table.integer('version').notNullable()
      table.integer('user_id').notNullable().references('users.id')
      table.timestamp('at', { useTz: true }).notNullable()
      table.string('action', 10).notNullable() // 'added' | 'updated' | 'removed'
      table.jsonb('changes').notNullable()
      table.text('note').nullable()
      table.index(['table_id', 'record_id'])
    })
  }

  async down() {
    for (const name of ['record_history', 'table_grants']) this.schema.dropTable(name)
    this.schema.raw('ALTER TABLE data_tables DROP CONSTRAINT data_tables_key_column_fk')
    this.schema.raw('ALTER TABLE data_tables DROP CONSTRAINT data_tables_display_column_fk')
    for (const name of ['data_columns', 'data_tables', 'module_grants', 'modules']) {
      this.schema.dropTable(name)
    }
    this.schema.raw('DROP SCHEMA IF EXISTS data CASCADE')
  }
}
