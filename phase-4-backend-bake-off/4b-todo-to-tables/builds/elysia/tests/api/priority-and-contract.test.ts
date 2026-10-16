import { BASIC } from '@hyperjump/json-schema/experimental'
import { validate as validateOpenApi31 } from '@hyperjump/json-schema/openapi-3-1'
import { validate as validateOpenApi } from '@readme/openapi-parser'
import { SQL } from 'bun'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { migrationsFolder, runMigrations } from '../../src/server/migrate'
import { todos } from '../../src/server/schema'
import { createServer } from '../../src/server/server'
import { PASSWORD, signUp, uniqueEmail } from '../support/accounts'
import { createTestDb } from '../support/test-db'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let app: ReturnType<typeof createApp>
let me: Awaited<ReturnType<typeof signUp>>

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	app = createApp(db)
	me = await signUp(app)
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

beforeEach(async () => {
	await db.delete(todos)
})

const add = async (title: string) => (await me.client.api.todos.post({ title })).data!
const list = async () => (await me.client.api.todos.get()).data!

// Every row of every application table, for "nothing else changed" comparisons.
const dumpTables = async (url: string) => {
	const sql = new SQL(url)
	const dump = {
		users: await sql`select * from users order by id`,
		todos: await sql`select * from todos order by id`,
		migrations: await sql`select hash, created_at from drizzle.__drizzle_migrations order by id`
	}
	await sql.close()
	return dump
}

const shippedMigrations = readMigrationFiles({ migrationsFolder }).length

// Rows reduced to the columns `like` has, so columns added by later migrations don't count.
const sameColumnsAs = (rows: Record<string, unknown>[], like: Record<string, unknown>[]) =>
	rows.map((row) => Object.fromEntries(Object.keys(like[0]).map((key) => [key, row[key]])))
const withPriority = (rows: Record<string, unknown>[]) => rows.map((row) => ({ ...row, priority: 'normal' }))

// A database as change 02 left it (migrations 0000 and 0001), with two people's todos in it.
const populatedChange02Db = async () => {
	const old = await createTestDb({ migrations: 2 })
	const sql = new SQL(old.url)
	const [sam] = await sql`insert into users (email, password_hash) values ('sam@example.com', 'x') returning id`
	const [kim] = await sql`insert into users (email, password_hash) values ('kim@example.com', 'x') returning id`
	await sql`insert into todos (title, done) values ('From before accounts', true)`
	await sql`insert into todos (title, done, created_by_id, updated_by_id) values ('Buy milk', false, ${sam.id}, ${kim.id})`
	await sql`insert into todos (title, done, created_by_id, updated_by_id) values ('Call Sam', true, ${kim.id}, ${kim.id})`
	await sql.close()
	return old
}

describe('Requirement: Set a priority', () => {
	test('Scenario: Make it urgent', async () => {
		await add('Buy bread')
		const milk = await add('Buy milk')
		await me.client.api.todos({ id: milk.id }).patch({ done: true })
		await add('Buy eggs')
		const before = await list()

		const { data, status } = await me.client.api.todos({ id: milk.id }).patch({ priority: 'high' })

		expect(status).toBe(200)
		expect(data?.priority).toBe('high')
		const after = await list()
		expect(after.map(({ title }) => title)).toEqual(['Buy eggs', 'Buy milk', 'Buy bread'])
		expect(after[1]).toEqual({ ...before[1], priority: 'high', version: before[1].version + 1 })
	})

	test('Requirement: Set a priority — changing anything else keeps it', async () => {
		const milk = await add('Buy milk')
		await me.client.api.todos({ id: milk.id }).patch({ priority: 'high' })

		await me.client.api.todos({ id: milk.id }).patch({ done: true })
		const renamed = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk', version: milk.version + 2 })

		expect(renamed.data).toMatchObject({ title: 'Buy oat milk', done: true, priority: 'high' })
	})

	test('Scenario: Add without choosing', async () => {
		const { data, status } = await me.client.api.todos.post({ title: 'Call Sam' })

		expect(status).toBe(201)
		expect(data?.priority).toBe('normal')
		expect((await list()).map(({ title, priority }) => ({ title, priority }))).toEqual([
			{ title: 'Call Sam', priority: 'normal' }
		])
	})

	test('Requirement: Set a priority — choosing one when adding', async () => {
		const { data } = await me.client.api.todos.post({ title: 'Call Sam', priority: 'low' })

		expect(data?.priority).toBe('low')
	})
})

describe('Requirement: Existing todos become normal', () => {
	test('Scenario: Upgrade my list', async () => {
		const old = await populatedChange02Db()
		const olderApp = createDb(old.url)
		try {
			const before = await dumpTables(old.url)

			await runMigrations(old.url)

			const after = await dumpTables(old.url)
			expect(sameColumnsAs(after.todos, withPriority(before.todos))).toEqual(withPriority(before.todos))
			const { client } = await signUp(createApp(olderApp))
			const shown = (await client.api.todos.get()).data!
			expect(
				shown.map(({ title, done, priority, createdBy }) => ({ title, done, priority, creator: createdBy?.email ?? null }))
			).toEqual([
				{ title: 'Call Sam', done: true, priority: 'normal', creator: 'kim@example.com' },
				{ title: 'Buy milk', done: false, priority: 'normal', creator: 'sam@example.com' },
				{ title: 'From before accounts', done: true, priority: 'normal', creator: null }
			])
		} finally {
			await olderApp.$client.close()
			await old.drop()
		}
	})
})

describe('Technical — Requirement: A published API contract', () => {
	test('Scenario: Use the API from the document alone', async () => {
		const base = 'http://localhost'
		const doc = await (await app.handle(new Request(`${base}/api/openapi/json`))).json()
		expect(doc.openapi).toBe('3.1.2')

		// Find each operation by what the document says it does, not by a path known in advance.
		const operations = Object.entries<Record<string, { summary?: string; responses: Record<string, unknown> }>>(
			doc.paths
		).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ path, method, ...op })))
		const find = (summary: string) => {
			const found = operations.find((op) => op.summary === summary)
			if (!found) throw new Error(`The document has no "${summary}" operation`)
			return found
		}
		const signIn = find('Sign in')
		const addTodo = find('Add a todo')
		const listTodos = find('List todos, newest first')
		const change = find('Rename, complete, reprioritise or move a todo')
		const remove = find('Delete a todo')

		// It tells a bad request from a missing todo from a server error, each with the Error shape.
		const errorRef = { $ref: '#/components/schemas/Error' }
		for (const status of ['400', '422', '404', '500']) {
			expect(change.responses[status]).toMatchObject({ content: { 'application/json': { schema: errorRef } } })
		}
		expect(doc.components.schemas.Error.required).toEqual(['error'])
		expect(doc.components.schemas.Todo.properties.priority.enum).toEqual(['low', 'normal', 'high'])
		expect(doc.components.securitySchemes.session).toEqual({ type: 'apiKey', in: 'cookie', name: 'session' })

		// Now use it like an ordinary HTTP client would.
		const email = uniqueEmail()
		await signUp(app, email)
		const call = (op: { path: string; method: string }, body?: unknown, cookie = '', id?: number) =>
			app.handle(
				new Request(`${base}${op.path.replace('{id}', String(id))}`, {
					method: op.method.toUpperCase(),
					headers: { 'content-type': 'application/json', cookie },
					body: body === undefined ? undefined : JSON.stringify(body)
				})
			)
		const signedIn = await call(signIn, { email, password: PASSWORD })
		expect(signedIn.status).toBe(200)
		const cookie = signedIn.headers.get('set-cookie')!.split(';')[0]

		const added = await call(addTodo, { title: 'Buy milk' }, cookie)
		expect(added.status).toBe(201)
		const { id } = await added.json()
		expect((await (await call(listTodos, undefined, cookie)).json()).map((todo: { id: number }) => todo.id)).toEqual([id])
		const changed = await call(change, { done: true, priority: 'high' }, cookie, id)
		expect(await changed.json()).toMatchObject({ id, title: 'Buy milk', done: true, priority: 'high' })
		expect((await call(remove, undefined, cookie, id)).status).toBe(204)
		expect((await call(change, { done: false }, cookie, id)).status).toBe(404)
		expect((await call(change, { done: 'yes' }, cookie, id)).status).toBe(422)
	})
	test('Requirement: A published API contract — the served document is valid OpenAPI 3.1', async () => {
		// Served the production way, with the built UI alongside, so its routes can't leak into the document.
		const ui = await mkdtemp(join(tmpdir(), 'todo-ui-'))
		await writeFile(join(ui, 'index.html'), '<!doctype html><title>Todos</title>')
		try {
			const server = await createServer(db, { ui })
			const doc = await (await server.handle(new Request('http://localhost/api/openapi/json'))).json()

			// The official OpenAPI 3.1 schema, with every Schema Object checked as JSON Schema 2020-12.
			const checked = await validateOpenApi31('https://spec.openapis.org/oas/3.1/schema-base', structuredClone(doc), BASIC)
			const problems = (checked.valid ? [] : (checked.errors ?? [])).map(({ instanceLocation, keyword }) => `${instanceLocation} ${keyword}`)
			expect({ valid: checked.valid, problems }).toEqual({ valid: true, problems: [] })
			// A second validator that also resolves every $ref.
			const parsed = await validateOpenApi(structuredClone(doc)).catch((error: Error) => ({ valid: false, error: error.message }))
			expect(parsed).toEqual({ valid: true, warnings: [], specification: 'OpenAPI' })
			expect(Object.keys(doc.paths)).toEqual([
				'/api/auth/sign-up',
				'/api/auth/sign-in',
				'/api/auth/sign-out',
				'/api/auth/me',
				'/api/todos',
				'/api/todos/move',
				'/api/todos/{id}',
				'/api/projects',
				'/api/projects/{id}',
				'/api/projects/{id}/star',
				'/api/health/ready',
				// Change 07: managing tables (each table's own record API is listed once it exists).
				'/api/tables',
				'/api/tables/modules',
				'/api/tables/{id}',
				'/api/tables/{id}/columns',
				'/api/tables/{id}/columns/{columnId}',
				'/api/tables/{id}/title-column',
				'/api/tables/{id}/import',
				'/api/tables/{id}/view',
				'/api/tables/{id}/records/{recordId}/activity',
				'/api/tables/{id}/records/{recordId}/comments',
				'/api/tables/{id}/records/{recordId}/files',
				'/api/tables/files/{id}'
			])
		} finally {
			await rm(ui, { recursive: true })
		}
	})
})

describe('Technical — Requirement: The contract is enforced both ways', () => {
	test('Scenario: A bad priority', async () => {
		const milk = await add('Buy milk')
		const before = await list()

		// Sent as a plain HTTP client would: the browser's types wouldn't allow it.
		const send = (method: string, path: string, body: unknown) =>
			app.handle(
				new Request(`http://localhost${path}`, {
					method,
					headers: { 'content-type': 'application/json', cookie: me.cookie },
					body: JSON.stringify(body)
				})
			)
		const added = await send('POST', '/api/todos', { title: 'Call Sam', priority: 'urgent' })
		const changed = await send('PATCH', `/api/todos/${milk.id}`, { title: 'Buy oat milk', priority: 'urgent' })

		expect(added.status).toBe(422)
		expect(await added.json()).toEqual({ error: 'Priority must be low, normal or high' })
		expect(changed.status).toBe(422)
		expect(await changed.json()).toEqual({ error: 'Priority must be low, normal or high' })
		expect(await list()).toEqual(before)
	})

	test('Scenario: The server builds a bad response', async () => {
		await add('Buy milk')
		// The "bug": a todo without a title reaches the response (only possible in this throwaway database).
		const sql = new SQL(testDb.url)
		await sql`alter table todos alter column title drop not null`
		await sql`update todos set title = null`
		const logged: unknown[][] = []
		const originalError = console.error
		console.error = (...line: unknown[]) => logged.push(line)
		try {
			const { status, data, error } = await me.client.api.todos.get()

			const body: unknown = error?.value
			expect(status).toBe(500)
			expect(body).toEqual({ error: 'Something went wrong' })
			expect(data).toBeNull()
			// It was the list's response contract that refused it, not a crash on the way.
			expect(logged).toEqual([['Response broke the contract at /0/title: Expected string']])
		} finally {
			console.error = originalError
			await db.delete(todos)
			await sql`alter table todos alter column title set not null`
			await sql.close()
		}
	})

	test('Requirement: The contract is enforced both ways — ids and versions are whole numbers in range', async () => {
		const milk = await add('Buy milk')
		const before = await list()
		const send = async (method: string, path: string, body?: string) => {
			const response = await app.handle(
				new Request(`http://localhost${path}`, {
					method,
					headers: { 'content-type': 'application/json', cookie: me.cookie },
					body
				})
			)
			return { status: response.status, body: await response.json() }
		}
		const todoId = { status: 422, body: { error: `Todo id must be a whole number from 1 to ${Number.MAX_SAFE_INTEGER}` } }
		const projectId = { status: 422, body: { error: `Project id must be a whole number from 1 to ${Number.MAX_SAFE_INTEGER}` } }
		const version = { status: 422, body: { error: 'Version must be a whole number from 1' } }

		for (const id of ['9223372036854775808', '1e30', '2.6', '0', '-1', 'milk']) {
			expect(await send('PATCH', `/api/todos/${id}`, '{"done":true}')).toEqual(todoId)
			expect(await send('DELETE', `/api/todos/${id}`)).toEqual(todoId)
			expect(await send('PATCH', `/api/projects/${id}`, '{"name":"Home"}')).toEqual(projectId)
			expect(await send('DELETE', `/api/projects/${id}`)).toEqual(projectId)
		}
		for (const bad of ['9223372036854775808', '1e30', '2.6', '0']) {
			expect(await send('PATCH', `/api/todos/${milk.id}`, `{"title":"Buy oat milk","version":${bad}}`)).toEqual(version)
		}
		expect(await list()).toEqual(before)
	})
})

describe('Technical — Requirement: Upgrades keep existing data', () => {
	test('Scenario: Upgrade a populated database', async () => {
		const old = await populatedChange02Db()
		try {
			const before = await dumpTables(old.url)

			await runMigrations(old.url)
			const afterFirst = await dumpTables(old.url)
			await runMigrations(old.url)
			const afterSecond = await dumpTables(old.url)

			expect(afterFirst.users).toEqual(before.users)
			expect(sameColumnsAs(afterFirst.todos, withPriority(before.todos))).toEqual(withPriority(before.todos))
			expect(afterFirst.migrations.length).toBe(shippedMigrations)
			expect(afterSecond).toEqual(afterFirst)
		} finally {
			await old.drop()
		}
	})

	test('Requirement: Upgrades keep existing data — two runs at once apply each migration once', async () => {
		const old = await populatedChange02Db()
		try {
			await Promise.all([runMigrations(old.url), runMigrations(old.url), runMigrations(old.url)])

			const after = await dumpTables(old.url)
			expect(after.migrations.length).toBe(shippedMigrations)
			expect(after.todos.map(({ priority }: { priority: string }) => priority)).toEqual(['normal', 'normal', 'normal'])
		} finally {
			await old.drop()
		}
	})

	test('Requirement: Upgrades keep existing data — a failed run can be retried after the cause is fixed', async () => {
		const old = await populatedChange02Db()
		const sql = new SQL(old.url)
		try {
			const before = await dumpTables(old.url)
			// The cause: something already uses the name the migration needs.
			await sql`create type priority as enum ('something else')`

			await expect(runMigrations(old.url)).rejects.toThrow()
			expect(await dumpTables(old.url)).toEqual(before)

			await sql`drop type priority`
			await runMigrations(old.url)
			const after = await dumpTables(old.url)
			expect(sameColumnsAs(after.todos, withPriority(before.todos))).toEqual(withPriority(before.todos))
		} finally {
			await sql.close()
			await old.drop()
		}
	})
})
