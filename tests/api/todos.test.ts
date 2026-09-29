import { treaty } from '@elysiajs/eden'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { todos } from '../../src/server/schema'
import { createTestDb } from '../support/test-db'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let api: ReturnType<typeof treaty<ReturnType<typeof createApp>>>

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	api = treaty(createApp(db))
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

beforeEach(async () => {
	await db.delete(todos)
})

const add = async (title: string) => {
	const { data, status } = await api.api.todos.post({ title })
	expect(status).toBe(201)
	return data!
}

const titles = async () => {
	const { data } = await api.api.todos.get()
	return data!.map((todo) => todo.title)
}

describe('Requirement: Add a todo', () => {
	test('Scenario: Add', async () => {
		await add('Buy bread')
		const created = await add('Buy milk')

		expect(created).toMatchObject({ title: 'Buy milk', done: false })
		expect(await titles()).toEqual(['Buy milk', 'Buy bread'])
	})

	test('Rule: whitespace at either end is removed', async () => {
		const created = await add('  Buy milk \t')

		expect(created.title).toBe('Buy milk')
	})

	test('Scenario: Blank title — adding', async () => {
		const { status, error } = await api.api.todos.post({ title: ' \t ' })

		const body: unknown = error?.value
		expect(status).toBe(422)
		expect(body).toEqual({ error: "Title can't be blank" })
		expect(await titles()).toEqual([])
	})

	test('Scenario: Blank title — renaming', async () => {
		const todo = await add('Buy milk')

		const { status } = await api.api.todos({ id: todo.id }).patch({ title: '   ' })

		expect(status).toBe(422)
		expect(await titles()).toEqual(['Buy milk'])
	})

	test('Scenario: Order stays put', async () => {
		const lower = await add('Buy milk')
		await add('Buy bread')

		await api.api.todos({ id: lower.id }).patch({ title: 'Buy oat milk' })
		await api.api.todos({ id: lower.id }).patch({ done: true })

		expect(await titles()).toEqual(['Buy bread', 'Buy oat milk'])
	})

	test('Scenario: Titles show exactly as typed', async () => {
		await add('<b>milk</b>')

		expect(await titles()).toEqual(['<b>milk</b>'])
	})
})

describe('Requirement: Rename a todo', () => {
	test('Scenario: Rename with the button', async () => {
		const todo = await add('Buy milk')

		const { data, status } = await api.api.todos({ id: todo.id }).patch({ title: 'Buy bread' })

		expect(status).toBe(200)
		expect(data).toMatchObject({ id: todo.id, title: 'Buy bread', done: false })
		expect(await titles()).toEqual(['Buy bread'])
	})
})

describe('Requirement: Delete a todo', () => {
	test('Scenario: Delete', async () => {
		const todo = await add('Buy bread')
		await add('Buy milk')

		const { status } = await api.api.todos({ id: todo.id }).delete()

		expect(status).toBe(204)
		expect(await titles()).toEqual(['Buy milk'])
	})
})

describe('Requirement: Mark a todo done', () => {
	test('Scenario: Toggle done', async () => {
		const todo = await add('Buy milk')

		const done = await api.api.todos({ id: todo.id }).patch({ done: true })
		expect(done.data?.done).toBe(true)

		const open = await api.api.todos({ id: todo.id }).patch({ done: false })
		expect(open.data?.done).toBe(false)
	})
})

describe('Requirement: Keep my todos', () => {
	test('Scenario: Come back later — a restarted app sees the same list', async () => {
		const milk = await add('Buy milk')
		const bread = await add('Buy bread')
		const eggs = await add('Buy eggs')
		await api.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk' })
		await api.api.todos({ id: bread.id }).patch({ done: true })
		await api.api.todos({ id: eggs.id }).delete()
		const before = (await api.api.todos.get()).data

		const restartedDb = createDb(testDb.url)
		const restarted = treaty(createApp(restartedDb))
		const after = (await restarted.api.todos.get()).data
		await restartedDb.$client.close()

		expect(after).toEqual(before)
		expect(after?.map(({ title, done }) => ({ title, done }))).toEqual([
			{ title: 'Buy bread', done: true },
			{ title: 'Buy oat milk', done: false }
		])
	})
})

describe('Security — Requirement: Errors don\'t reveal internals', () => {
	test("Scenario: A title the database can't store", async () => {
		const { status, error } = await api.api.todos.post({ title: 'Buy\u0000milk' })

		const body: unknown = error?.value
		expect(status).toBe(422)
		expect(body).toEqual({ error: "Title can't be saved: it contains a character that isn't allowed" })
		expect(await titles()).toEqual([])
	})

	test("Scenario: A title the database can't store — renaming", async () => {
		const todo = await add('Buy milk')

		const { status } = await api.api.todos({ id: todo.id }).patch({ title: 'Buy\u0000bread' })

		expect(status).toBe(422)
		expect(await titles()).toEqual(['Buy milk'])
	})
})

describe('ENGINEERING: error responses', () => {
	test('a missing todo is reported as not found', async () => {
		const { status, error } = await api.api.todos({ id: 999999 }).delete()

		expect(status).toBe(404)
		expect(error?.value).toEqual({ error: 'Todo not found' })
	})

	test('never expose internal details such as SQL or stack traces', async () => {
		const brokenDb = createDb(testDb.url)
		await brokenDb.$client.close()
		const broken = treaty(createApp(brokenDb))
		const originalError = console.error
		console.error = () => {}

		const { status, error } = await broken.api.todos.get()
		console.error = originalError

		expect(status).toBe(500)
		expect(error?.value).toEqual({ error: 'Something went wrong' })
	})
})
