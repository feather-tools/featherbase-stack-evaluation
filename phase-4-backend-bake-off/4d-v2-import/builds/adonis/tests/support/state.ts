/**
 * A clean slate between tests: every app table truncated (ids restarted),
 * and the "data" schema (the tables people create) dropped and made again.
 */
import db from '@adonisjs/lucid/services/db'

export async function resetState() {
  await db.rawQuery('DROP SCHEMA IF EXISTS data CASCADE')
  await db.rawQuery('CREATE SCHEMA data')
  const all = await db.connection().getAllTables(['public'])
  const tables = all.filter((t) => !t.startsWith('adonis_schema'))
  if (tables.length) {
    await db.rawQuery(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`)
  }
}
