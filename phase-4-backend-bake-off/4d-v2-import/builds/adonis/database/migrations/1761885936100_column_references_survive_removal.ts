import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A column can be removed while imports remember it: an Import column that
 * mapped into it, and a table's key or display column, point at nothing
 * instead of blocking the removal. "A mapped column is gone" and "Run again
 * after a column is gone" read the missing column from there.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw(`
      ALTER TABLE import_columns DROP CONSTRAINT import_columns_column_id_foreign,
        ADD CONSTRAINT import_columns_column_id_foreign FOREIGN KEY (column_id)
          REFERENCES data_columns(id) ON DELETE SET NULL;
      ALTER TABLE data_tables DROP CONSTRAINT data_tables_key_column_fk,
        ADD CONSTRAINT data_tables_key_column_fk FOREIGN KEY (key_column_id)
          REFERENCES data_columns(id) ON DELETE SET NULL;
      ALTER TABLE data_tables DROP CONSTRAINT data_tables_display_column_fk,
        ADD CONSTRAINT data_tables_display_column_fk FOREIGN KEY (display_column_id)
          REFERENCES data_columns(id) ON DELETE SET NULL;
      ALTER TABLE imports DROP CONSTRAINT imports_match_column_id_foreign,
        ADD CONSTRAINT imports_match_column_id_foreign FOREIGN KEY (match_column_id)
          REFERENCES data_columns(id) ON DELETE SET NULL;
    `)
  }

  async down() {
    this.schema.raw(`
      ALTER TABLE import_columns DROP CONSTRAINT import_columns_column_id_foreign,
        ADD CONSTRAINT import_columns_column_id_foreign FOREIGN KEY (column_id) REFERENCES data_columns(id);
      ALTER TABLE data_tables DROP CONSTRAINT data_tables_key_column_fk,
        ADD CONSTRAINT data_tables_key_column_fk FOREIGN KEY (key_column_id) REFERENCES data_columns(id);
      ALTER TABLE data_tables DROP CONSTRAINT data_tables_display_column_fk,
        ADD CONSTRAINT data_tables_display_column_fk FOREIGN KEY (display_column_id) REFERENCES data_columns(id);
      ALTER TABLE imports DROP CONSTRAINT imports_match_column_id_foreign,
        ADD CONSTRAINT imports_match_column_id_foreign FOREIGN KEY (match_column_id) REFERENCES data_columns(id);
    `)
  }
}
