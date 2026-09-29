import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { projects, todos } from '../../src/server/schema'
import { PASSWORD, signUp } from '../support/accounts'
import { createTestDb } from '../support/test-db'
import { treaty } from '@elysiajs/eden'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let app: ReturnType<typeof createApp>
let me: Awaited<ReturnType<typeof signUp>>
let sam: Awaited<ReturnType<typeof signUp>>

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	app = createApp(db)
	me = await signUp(app)
	sam = await signUp(app)
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

beforeEach(async () => {
	await db.delete(todos)
	await db.delete(projects)
})

const createProject = async (name: string) => (await me.client.api.projects.post({ name })).data!
const starredNames = async (client: typeof me.client) =>
	(await client.api.projects.get()).data!.filter(({ starred }) => starred).map(({ name }) => name)
const addTodo = async (title: string, projectId: number | null = null) =>
	(await me.client.api.todos.post({ title, projectId })).data!

describe('Requirement: Star projects as tabs', () => {
	test('Scenario: Pin a project', async () => {
		// Someone of their own, since they sign out.
		const pat = await signUp(app)
		const home = await createProject('Home')
		await createProject('Errands')

		const { status } = await pat.client.api.projects({ id: home.id }).star.put()

		expect(status).toBe(204)
		expect(await starredNames(pat.client)).toEqual(['Home'])
		// Signed out and back in: a new session sees the same stars.
		await pat.client.api.auth['sign-out'].post()
		expect((await pat.client.api.projects.get()).status).toBe(401)
		const signedIn = await treaty(app).api.auth['sign-in'].post({ email: pat.email, password: PASSWORD })
		const cookie = signedIn.response.headers.get('set-cookie')!.split(';')[0]
		expect(await starredNames(treaty(app, { headers: { cookie } }))).toEqual(['Home'])
	})

	test("Scenario: Someone else's stars", async () => {
		const errands = await createProject('Errands')

		await sam.client.api.projects({ id: errands.id }).star.put()

		expect(await starredNames(sam.client)).toEqual(['Errands'])
		expect(await starredNames(me.client)).toEqual([])
	})

	test('Requirement: Star projects as tabs — unstarring removes only the star, and a repeat changes nothing', async () => {
		const home = await createProject('Home')
		await me.client.api.projects({ id: home.id }).star.put()
		await me.client.api.projects({ id: home.id }).star.put()
		expect(await starredNames(me.client)).toEqual(['Home'])

		const first = await me.client.api.projects({ id: home.id }).star.delete()
		const again = await me.client.api.projects({ id: home.id }).star.delete()

		expect([first.status, again.status]).toEqual([204, 204])
		expect((await me.client.api.projects.get()).data!.map(({ name, starred }) => ({ name, starred }))).toEqual([
			{ name: 'Home', starred: false }
		])
		const gone = await me.client.api.projects({ id: home.id + 1000 }).star.put()
		expect(gone.status).toBe(404)
		expect(gone.error?.value as unknown).toEqual({ error: 'Project not found' })
	})

	test('Requirement: Star projects as tabs — tabs are in the order I starred them', async () => {
		const home = await createProject('Home')
		const errands = await createProject('Errands')
		const garden = await createProject('Garden')
		for (const project of [garden, home, errands]) await me.client.api.projects({ id: project.id }).star.put()

		const listed = (await me.client.api.projects.get()).data!
		const tabs = listed
			.filter(({ starred }) => starred)
			.sort((a, b) => a.tab! - b.tab!)
			.map(({ name }) => name)

		expect(listed.map(({ name }) => name)).toEqual(['Errands', 'Garden', 'Home'])
		expect(tabs).toEqual(['Garden', 'Home', 'Errands'])
		expect(listed.map(({ tab }) => tab)).toEqual([3, 1, 2])
	})
})

describe('Requirement: Move tasks easily', () => {
	test('Scenario: Move several', async () => {
		const errands = await createProject('Errands')
		const milk = await addTodo('Buy milk', errands.id)
		const passport = await addTodo('Renew passport', errands.id)
		const tap = await addTodo('Fix the tap', errands.id)

		const { status, data } = await me.client.api.todos.move.post({ ids: [milk.id, passport.id], projectId: null })

		expect(status).toBe(200)
		expect(data!.map(({ title, projectId }) => ({ title, projectId }))).toEqual([
			{ title: 'Renew passport', projectId: null },
			{ title: 'Buy milk', projectId: null }
		])
		const all = (await me.client.api.todos.get()).data!
		expect(all.map(({ title, projectId, priority, done }) => ({ title, projectId, priority, done }))).toEqual([
			{ title: 'Fix the tap', projectId: errands.id, priority: 'normal', done: false },
			{ title: 'Renew passport', projectId: null, priority: 'normal', done: false },
			{ title: 'Buy milk', projectId: null, priority: 'normal', done: false }
		])
		expect(tap.projectId).toBe(errands.id)
	})

	test('Requirement: Move tasks easily — several move together or not at all', async () => {
		const home = await createProject('Home')
		const milk = await addTodo('Buy milk')
		const before = (await me.client.api.todos.get()).data!

		const gone = await me.client.api.todos.move.post({ ids: [milk.id, milk.id + 1000], projectId: home.id })
		const nowhere = await me.client.api.todos.move.post({ ids: [milk.id], projectId: home.id + 1000 })

		expect(gone.status).toBe(404)
		expect(gone.error?.value as unknown).toEqual({ error: 'Todo not found' })
		expect(nowhere.status).toBe(422)
		expect(nowhere.error?.value as unknown).toEqual({ error: "That project doesn't exist" })
		expect((await me.client.api.todos.get()).data!).toEqual(before)
	})
})
