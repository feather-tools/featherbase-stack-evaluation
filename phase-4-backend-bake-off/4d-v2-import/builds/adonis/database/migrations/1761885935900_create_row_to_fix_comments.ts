import { BaseSchema } from '@adonisjs/lucid/schema'

/** Comments on a waiting row ("Assign and discuss"): anyone who can view the table may comment. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('row_to_fix_comments', (table) => {
      table.bigIncrements('id')
      table
        .bigInteger('row_to_fix_id')
        .notNullable()
        .references('rows_to_fix.id')
        .onDelete('CASCADE')
      table.integer('user_id').notNullable().references('users.id')
      table.text('body').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['row_to_fix_id'])
    })
  }

  async down() {
    this.schema.dropTable('row_to_fix_comments')
  }
}
