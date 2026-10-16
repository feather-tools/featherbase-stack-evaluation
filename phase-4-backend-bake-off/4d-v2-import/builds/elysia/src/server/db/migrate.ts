import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDb } from './client'

export async function runMigrations(url: string) {
  const { db, pool } = createDb(url, 1)
  try {
    await migrate(db, { migrationsFolder: new URL('../../../drizzle', import.meta.url).pathname })
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  await runMigrations(Bun.env.DATABASE_URL!)
  console.log('Migrations applied.')
}
