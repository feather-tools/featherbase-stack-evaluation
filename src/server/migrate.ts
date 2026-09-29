import { migrate } from 'drizzle-orm/bun-sql/migrator'
import { createDb } from './db'

export const migrationsFolder = `${import.meta.dir}/../../drizzle`

export const runMigrations = async (url: string, folder = migrationsFolder) => {
	const db = createDb(url)
	try {
		await migrate(db, { migrationsFolder: folder })
	} finally {
		await db.$client.close()
	}
}

if (import.meta.main) {
	const url = process.env.DATABASE_URL
	if (!url) throw new Error('DATABASE_URL is not set')
	await runMigrations(url)
	console.log('Migrations applied')
}
