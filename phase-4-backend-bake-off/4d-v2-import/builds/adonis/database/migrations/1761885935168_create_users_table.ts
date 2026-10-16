import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'users'

  async up() {
    this.schema.createTable(this.tableName, (table) => {
      table.increments('id').notNullable()
      table.string('full_name').nullable()
      table.string('email', 254).notNullable().unique()
      table.string('password').notNullable()
      table.boolean('is_admin').notNullable().defaultTo(false)
      /** Profile settings; blank means "use my browser's". */
      table.string('time_zone', 64).nullable()
      table.string('date_order', 3).nullable() // 'dmy' | 'mdy' | 'ymd'
      table.string('country', 2).nullable() // ISO 3166-1 alpha-2

      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })
    this.schema.raw(
      `ALTER TABLE users ADD CONSTRAINT users_date_order_check CHECK (date_order IN ('dmy', 'mdy', 'ymd'))`
    )
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
