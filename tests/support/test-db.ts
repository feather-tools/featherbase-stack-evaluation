import { SQL } from 'bun'
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrationsFolder, runMigrations } from '../../src/server/migrate'

const adminUrl = () => {
	const url = process.env.DATABASE_URL
	if (!url) throw new Error('DATABASE_URL is not set (use the development database)')
	return url
}

// Drops a disposable test database; refuses any name that isn't todo_elysia_t_*.
export const dropTestDb = async (name: string) => {
	if (!/^todo_elysia_t_[a-z0-9]+$/.test(name)) throw new Error('Refusing to drop a non-test database')
	const admin = new SQL(adminUrl())
	try {
		// FORCE can't end a connection another role holds briefly (such as a
		// PostgreSQL background worker): wait for it to go and try again.
		for (let attempt = 1; ; attempt++) {
			try {
				await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
				return
			} catch (error) {
				const errno = (error as { errno?: string }).errno
				if (attempt >= 20 || (errno !== '42501' && errno !== '55006')) throw error
				await Bun.sleep(250)
			}
		}
	} finally {
		await admin.close()
	}
}

// Applies only the first `count` migrations, as an older version of the app would have.
export const migrateUpTo = async (url: string, count: number) => {
	const journal = JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8'))
	const folder = await mkdtemp(join(tmpdir(), 'todo-migrations-'))
	try {
		await mkdir(join(folder, 'meta'))
		journal.entries = journal.entries.slice(0, count)
		await writeFile(join(folder, 'meta/_journal.json'), JSON.stringify(journal))
		for (const { tag } of journal.entries) {
			await writeFile(join(folder, `${tag}.sql`), await readFile(join(migrationsFolder, `${tag}.sql`)))
		}
		await runMigrations(url, folder)
	} finally {
		await rm(folder, { recursive: true })
	}
}

// Creates a disposable database named todo_elysia_t_*, using the login in
// DATABASE_URL (the development database) only to create and drop it. It is
// fully migrated unless `migrations` says how many to apply.
export const createTestDb = async ({ migrations }: { migrations?: number } = {}) => {
	const name = `todo_elysia_t_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
	const admin = new SQL(adminUrl())
	await admin.unsafe(`CREATE DATABASE ${name}`)
	await admin.close()

	const url = new URL(adminUrl())
	url.pathname = `/${name}`
	if (migrations === undefined) await runMigrations(url.toString())
	else await migrateUpTo(url.toString(), migrations)

	return { url: url.toString(), drop: () => dropTestDb(name) }
}
