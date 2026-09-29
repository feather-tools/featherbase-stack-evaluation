import { SQL } from 'bun'
import { runMigrations } from '../../src/server/migrate'

// Creates a disposable, migrated database named todo_elysia_t_*, using the
// login in DATABASE_URL (the development database) only to create and drop it.
export const createTestDb = async () => {
	const baseUrl = process.env.DATABASE_URL
	if (!baseUrl) throw new Error('DATABASE_URL is not set (use the development database)')
	const name = `todo_elysia_t_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
	const admin = new SQL(baseUrl)
	await admin.unsafe(`CREATE DATABASE ${name}`)
	await admin.close()

	const url = new URL(baseUrl)
	url.pathname = `/${name}`
	await runMigrations(url.toString())

	return {
		url: url.toString(),
		drop: async () => {
			const admin = new SQL(baseUrl)
			await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
			await admin.close()
		}
	}
}
