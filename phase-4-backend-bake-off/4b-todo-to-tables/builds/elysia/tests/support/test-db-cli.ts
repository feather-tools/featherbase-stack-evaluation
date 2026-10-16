import { SQL } from 'bun'
import { createTestDb, dropTestDb } from './test-db'

// Used by the Playwright tests, which run under Node:
//   bun tests/support/test-db-cli.ts create        → prints the new database URL
//   bun tests/support/test-db-cli.ts drop <url>    → drops that todo_elysia_t_* database
//   bun tests/support/test-db-cli.ts sql <url> <statement> → runs one statement in a test database
const [command, target, statement] = process.argv.slice(2)

if (command === 'create') {
	const { url } = await createTestDb()
	process.stdout.write(url)
} else if (command === 'drop' && target) {
	await dropTestDb(new URL(target).pathname.slice(1))
} else if (command === 'sql' && target && statement) {
	if (!new URL(target).pathname.startsWith('/todo_elysia_t_')) throw new Error('Only test databases')
	const sql = new SQL(target)
	await sql.unsafe(statement)
	await sql.close()
} else {
	throw new Error('Usage: test-db-cli.ts create | drop <url> | sql <url> <statement>')
}
