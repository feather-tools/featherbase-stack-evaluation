import { SQL } from 'bun'
import { runMigrations } from '../../src/server/migrate'

const adminUrl = () => {
	const url = process.env.DATABASE_URL
	if (!url) throw new Error('DATABASE_URL is not set (use the development database)')
	return url
}

// Drops a disposable test database; refuses any name that isn't todo_elysia_t_*.
export const dropTestDb = async (name: string) => {
	if (!/^todo_elysia_t_[a-z0-9]+$/.test(name)) throw new Error('Refusing to drop a non-test database')
	const admin = new SQL(adminUrl())
	await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
	await admin.close()
}

// Creates a disposable, migrated database named todo_elysia_t_*, using the
// login in DATABASE_URL (the development database) only to create and drop it.
export const createTestDb = async () => {
	const name = `todo_elysia_t_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
	const admin = new SQL(adminUrl())
	await admin.unsafe(`CREATE DATABASE ${name}`)
	await admin.close()

	const url = new URL(adminUrl())
	url.pathname = `/${name}`
	await runMigrations(url.toString())

	return { url: url.toString(), drop: () => dropTestDb(name) }
}
