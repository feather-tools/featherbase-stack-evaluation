import { SQL } from 'bun'
import { createTestDb } from './test-db'

// Used by the Playwright setup, which runs under Node:
//   bun tests/support/test-db-cli.ts create      → prints the new database URL
//   bun tests/support/test-db-cli.ts drop <url>  → drops that todo_elysia_t_* database
const [command, target] = process.argv.slice(2)

if (command === 'create') {
	const { url } = await createTestDb()
	process.stdout.write(url)
} else if (command === 'drop' && target) {
	const name = new URL(target).pathname.slice(1)
	if (!/^todo_elysia_t_[a-z0-9]+$/.test(name)) throw new Error('Refusing to drop a non-test database')
	const admin = new SQL(process.env.DATABASE_URL!)
	await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
	await admin.close()
} else {
	throw new Error('Usage: test-db-cli.ts create | drop <url>')
}
