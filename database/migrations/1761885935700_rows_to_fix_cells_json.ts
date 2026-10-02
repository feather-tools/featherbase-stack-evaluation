import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * A waiting row keeps its cells exactly as the file had them, including a
 * character Postgres text can't hold (NUL, G2). jsonb can't store \u0000;
 * json keeps the text as written. Nothing queries inside these two columns,
 * so they lose nothing by not being jsonb.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.raw(`ALTER TABLE rows_to_fix
      ALTER COLUMN original_cells TYPE json USING original_cells::json,
      ALTER COLUMN current_cells TYPE json USING current_cells::json`)
  }

  /** Back to jsonb; a NUL can't go there, so its escape becomes ␀ (U+2400). */
  async down() {
    const nul = String.raw`\u0000`
    const shown = String.raw`␀`
    this.schema.raw(`ALTER TABLE rows_to_fix
      ALTER COLUMN original_cells TYPE jsonb USING replace(original_cells::text, '${nul}', '${shown}')::jsonb,
      ALTER COLUMN current_cells TYPE jsonb USING replace(current_cells::text, '${nul}', '${shown}')::jsonb`)
  }
}
