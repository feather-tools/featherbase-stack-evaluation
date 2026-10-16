import { SQL } from 'bun'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sql'
import { migrate } from 'drizzle-orm/bun-sql/migrator'

export const migrationsFolder = `${import.meta.dir}/../../drizzle`

// Any fixed number; every run of this app's migrations takes the same lock.
const MIGRATION_LOCK = 8_103_2026

// Drizzle applies all pending migrations in one transaction, so a failed run
// changes nothing and can be retried. It reads what is already applied before
// that transaction, though, so two runs at once could both apply the same
// migration: an advisory lock makes the second wait. One connection, because
// the lock belongs to the session that took it.
export const runMigrations = async (url: string, folder = migrationsFolder) => {
	const client = new SQL({ url, max: 1 })
	const db = drizzle({ client })
	try {
		await db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK})`)
		await migrate(db, { migrationsFolder: folder })
	} finally {
		await client.close()
	}
}

if (import.meta.main) {
	const url = process.env.DATABASE_URL
	if (!url) throw new Error('DATABASE_URL is not set')
	await runMigrations(url)
	console.log('Migrations applied')
}
