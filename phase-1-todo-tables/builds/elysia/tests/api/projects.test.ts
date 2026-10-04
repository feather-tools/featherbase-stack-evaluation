import { SQL } from 'bun'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { runMigrations } from '../../src/server/migrate'
import { projects, todos } from '../../src/server/schema'
import { signUp } from '../support/accounts'
import { createTestDb } from '../support/test-db'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let app: ReturnType<typeof createApp>
let api: Awaited<ReturnType<typeof signUp>>['client']
let cookie: string

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	app = createApp(db)
	;({ client: api, cookie } = await signUp(app))
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

beforeEach(async () => {
	await db.delete(todos)
	await db.delete(projects)
})

const createProject = async (name: string) => {
	const { data, status } = await api.api.projects.post({ name })
	expect(status).toBe(201)
	return data!
}
const projectNames = async () => (await api.api.projects.get()).data!.map(({ name }) => name)
const list = async () => (await api.api.todos.get()).data!

// 190 letters, 5 thumbs with skin tone and 5 families (each several code points): 200 characters.
const family = '\u{1F468}‍\u{1F469}‍\u{1F467}'
const emojiTitle = `${'a'.repeat(190)}${'\u{1F44D}\u{1F3FD}'.repeat(5)}${family.repeat(5)}`

describe('Requirement: Manage projects', () => {
	test('Scenario: Create a project', async () => {
		const { data, status } = await api.api.projects.post({ name: '  Home ' })

		expect(status).toBe(201)
		expect(data?.name).toBe('Home')
		expect(await projectNames()).toEqual(['Home'])
	})

	test('Requirement: Manage projects — rename and delete', async () => {
		const home = await createProject('Home')
		await createProject('Errands')

		const renamed = await api.api.projects({ id: home.id }).patch({ name: 'House' })
		const deleted = await api.api.projects({ id: home.id }).delete()

		expect(renamed.data?.name).toBe('House')
		expect(deleted.status).toBe(204)
		expect(await projectNames()).toEqual(['Errands'])
	})
})

describe('Requirement: Put todos in projects', () => {
	test('Scenario: Move a todo', async () => {
		const home = await createProject('Home')
		const errands = await createProject('Errands')
		const { data: milk } = await api.api.todos.post({ title: 'Buy milk', projectId: home.id, priority: 'high' })
		await api.api.todos({ id: milk!.id }).patch({ done: true })

		const { data, status } = await api.api.todos({ id: milk!.id }).patch({ projectId: errands.id })

		expect(status).toBe(200)
		expect(data).toMatchObject({ title: 'Buy milk', priority: 'high', done: true, projectId: errands.id })
		expect((await list()).map(({ title, projectId }) => ({ title, projectId }))).toEqual([
			{ title: 'Buy milk', projectId: errands.id }
		])
	})

	test('Requirement: Put todos in projects — take it out, and no project that does not exist', async () => {
		const home = await createProject('Home')
		const { data: milk } = await api.api.todos.post({ title: 'Buy milk', projectId: home.id })

		const out = await api.api.todos({ id: milk!.id }).patch({ projectId: null })
		const nowhere = await api.api.todos({ id: milk!.id }).patch({ projectId: 999_999 })

		expect(out.data?.projectId).toBeNull()
		expect(nowhere.status).toBe(422)
		expect(nowhere.error?.value as unknown).toEqual({ error: "That project doesn't exist" })
		expect((await list())[0].projectId).toBeNull()
	})

	test('Requirement: Put todos in projects — a project id must be a whole number, and one that exists', async () => {
		const home = await createProject('Home')
		const { data: milk } = await api.api.todos.post({ title: 'Buy milk', projectId: home.id })
		const before = await list()
		// Raw JSON, as any HTTP client could send it: these numbers don't survive JSON.stringify.
		const send = async (method: string, path: string, body: string) => {
			const response = await app.handle(
				new Request(`http://localhost${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body })
			)
			return { status: response.status, body: await response.json() }
		}
		const notAnId = { status: 422, body: { error: 'Project must be a project id or null' } }
		const noSuchProject = { status: 422, body: { error: "That project doesn't exist" } }

		for (const projectId of ['9223372036854775808', '1e30', `${home.id + 0.6}`, '0', '-1', '"Home"']) {
			expect(await send('POST', '/api/todos', `{"title":"Call Sam","projectId":${projectId}}`)).toEqual(notAnId)
			expect(await send('PATCH', `/api/todos/${milk!.id}`, `{"projectId":${projectId}}`)).toEqual(notAnId)
		}
		expect(await send('POST', '/api/todos', `{"title":"Call Sam","projectId":${Number.MAX_SAFE_INTEGER}}`)).toEqual(noSuchProject)
		expect(await send('PATCH', `/api/todos/${milk!.id}`, `{"projectId":${Number.MAX_SAFE_INTEGER}}`)).toEqual(noSuchProject)
		expect(await list()).toEqual(before)
	})

	test('Requirement: Put todos in projects — existing todos start without a project', async () => {
		const old = await createTestDb({ migrations: 3 })
		const sql = new SQL(old.url)
		try {
			await sql`insert into todos (title, done, priority) values ('Buy milk', true, 'high')`
			await runMigrations(old.url)
			const [todo] = await sql`select title, done, priority, project_id, version from todos`

			expect(todo).toEqual({ title: 'Buy milk', done: true, priority: 'high', project_id: null, version: 1 })
		} finally {
			await sql.close()
			await old.drop()
		}
	})
})

describe('Requirement: Keep projects that still have todos', () => {
	test('Scenario: Delete a busy project', async () => {
		const errands = await createProject('Errands')
		await api.api.todos.post({ title: 'Buy milk', projectId: errands.id })
		const before = await list()

		const { status, error } = await api.api.projects({ id: errands.id }).delete()

		expect(status).toBe(409)
		expect(error?.value as unknown).toEqual({ error: 'This project still has todos: move or delete them first' })
		expect(await projectNames()).toEqual(['Errands'])
		expect(await list()).toEqual(before)
	})
})

describe('Requirement: Titles follow clear rules', () => {
	test("Scenario: A title that's too long", async () => {
		const milk = (await api.api.todos.post({ title: 'Buy milk' })).data!
		const home = await createProject('Home')
		const tooLong = 'a'.repeat(201)

		const add = await api.api.todos.post({ title: tooLong })
		const rename = await api.api.todos({ id: milk.id }).patch({ title: tooLong, version: milk.version })
		const project = await api.api.projects.post({ name: tooLong })
		const renameProject = await api.api.projects({ id: home.id }).patch({ name: tooLong })

		expect([add.status, rename.status, project.status, renameProject.status]).toEqual([422, 422, 422, 422])
		expect(add.error?.value as unknown).toEqual({ error: 'Title is too long: 201 characters, at most 200' })
		expect(rename.error?.value as unknown).toEqual({ error: 'Title is too long: 201 characters, at most 200' })
		expect(project.error?.value as unknown).toEqual({ error: 'Project name is too long: 201 characters, at most 200' })
		expect((await list()).map(({ title }) => title)).toEqual(['Buy milk'])
		expect(await projectNames()).toEqual(['Home'])
	})

	test('Scenario: Emoji count as characters', async () => {
		const add = await api.api.todos.post({ title: emojiTitle })
		const project = await api.api.projects.post({ name: emojiTitle })

		expect(add.status).toBe(201)
		expect(add.data?.title).toBe(emojiTitle)
		expect((await list())[0].title).toBe(emojiTitle)
		expect(project.data?.name).toBe(emojiTitle)
	})

	test('Requirement: Titles follow clear rules — no line breaks, whitespace trimmed', async () => {
		const breaks = await api.api.todos.post({ title: 'Buy\nmilk' })
		const separator = await api.api.todos.post({ title: `Buy${String.fromCharCode(0x2028)}milk` })
		const trimmed = await api.api.todos.post({ title: '　\t Buy milk \u0085' })

		expect(breaks.error?.value as unknown).toEqual({ error: "Title can't contain line breaks" })
		expect(separator.status).toBe(422)
		expect(trimmed.data?.title).toBe('Buy milk')
	})

	test('Requirement: Titles follow clear rules — existing titles that break them are listed, not changed', async () => {
		const long = 'x'.repeat(224)
		const sql = new SQL(testDb.url)
		await sql`insert into todos (title) values (${long}), (${'Two\nlines'}), ('Fine')`
		await sql.close()

		const shown = await list()
		const lineBreak = shown.find(({ title }) => title === 'Two\nlines')!
		// Still usable: changing something other than the title doesn't reject it.
		const done = await api.api.todos({ id: lineBreak.id }).patch({ done: true })

		expect(shown.map(({ title, titleProblem }) => ({ title, titleProblem }))).toEqual([
			{ title: 'Fine', titleProblem: null },
			{ title: 'Two\nlines', titleProblem: "Title can't contain line breaks" },
			{ title: long, titleProblem: 'Title is too long: 224 characters, at most 200' }
		])
		expect(done.status).toBe(200)
		expect(done.data?.title).toBe('Two\nlines')
	})
})
