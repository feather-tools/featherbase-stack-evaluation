import { BaseSchema } from '@adonisjs/lucid/schema'

/** How finely a Date & time column I imported shows its times, kept so Run again repeats it. */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('import_columns', (table) => {
      table.string('time_precision', 12).nullable()
    })
  }

  async down() {
    this.schema.alterTable('import_columns', (table) => {
      table.dropColumn('time_precision')
    })
  }
}
