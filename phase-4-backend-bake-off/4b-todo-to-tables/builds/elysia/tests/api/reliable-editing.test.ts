import { treaty } from '@elysiajs/eden'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { todos } from '../../src/server/schema'
import { signUp, uniqueEmail } from '../support/accounts'
import { startDbProxy } from '../support/db-proxy'
import { createTestDb } from '../support/test-db'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let app: ReturnType<typeof createApp>
let me: Awaited<ReturnType<typeof signUp>>
let sam: Awaited<ReturnType<typeof signUp>>

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	app = createApp(db)
	me = await signUp(app, uniqueEmail('me'))
	sam = await signUp(app, uniqueEmail('sam'))
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

beforeEach(async () => {
	await db.delete(todos)
})

const list = async () => (await me.client.api.todos.get()).data!
const unavailable = { error: "Can't save right now: the database is unavailable. Try again shortly." }

describe('Requirement: Competing edits are caught', () => {
	test('Scenario: Someone saved first', async () => {
		const milk = (await me.client.api.todos.post({ title: 'Buy milk' })).data!
		// Both of us opened "Buy milk" at the same version.
		const samsSave = await sam.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk', version: milk.version })

		const mine = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy soy milk', version: milk.version })

		expect(samsSave.status).toBe(200)
		expect(mine.status).toBe(409)
		const conflict = mine.error?.value as { error: string; current: { title: string; version: number; updatedBy: { email: string } } }
		expect(conflict.error).toBe('Someone else changed this todo')
		expect(conflict.current.title).toBe('Buy oat milk')
		expect(conflict.current.updatedBy.email).toBe(sam.email)
		expect((await list()).map(({ title }) => title)).toEqual(['Buy oat milk'])

		// Save mine anyway: deliberately, from the version I've now seen.
		const anyway = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy soy milk', version: conflict.current.version })
		expect(anyway.status).toBe(200)
		expect((await list()).map(({ title }) => title)).toEqual(['Buy soy milk'])
	})

	test('Scenario: Someone deleted it', async () => {
		const milk = (await me.client.api.todos.post({ title: 'Buy milk' })).data!
		await sam.client.api.todos({ id: milk.id }).delete()

		const { status, error } = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk', version: milk.version })

		expect(status).toBe(404)
		expect(error?.value as unknown).toEqual({ error: 'Todo not found' })
		expect(await list()).toEqual([])
	})

	test('Requirement: Competing edits are caught — renaming without a version is refused', async () => {
		const milk = (await me.client.api.todos.post({ title: 'Buy milk' })).data!

		const { status, error } = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk' })

		expect(status).toBe(422)
		expect(error?.value as unknown).toEqual({ error: 'Version is required when renaming' })
		expect((await list())[0].title).toBe('Buy milk')
	})
})

describe('Requirement: No duplicates from lost replies', () => {
	test('Scenario: The reply is lost', async () => {
		const requestId = crypto.randomUUID()

		const first = await me.client.api.todos.post({ title: 'Buy milk', requestId })
		// The reply never arrived, so the same add is sent again.
		const retry = await me.client.api.todos.post({ title: 'Buy milk', requestId })

		expect(first.status).toBe(201)
		expect(retry.status).toBe(201)
		expect(retry.data?.id).toBe(first.data!.id)
		expect((await list()).map(({ title }) => title)).toEqual(['Buy milk'])
	})

	test('Requirement: No duplicates from lost replies — a retried rename is not a conflict', async () => {
		const milk = (await me.client.api.todos.post({ title: 'Buy milk' })).data!

		await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk', version: milk.version })
		const retry = await me.client.api.todos({ id: milk.id }).patch({ title: 'Buy oat milk', version: milk.version })

		expect(retry.status).toBe(200)
		expect(retry.data?.title).toBe('Buy oat milk')
	})
})

describe('Requirement: An unavailable database is never hidden', () => {
	test('Scenario: The database goes away and returns', async () => {
		const proxy = await startDbProxy(testDb.url)
		const proxiedDb = createDb(proxy.url)
		const proxied = treaty(createApp(proxiedDb), { headers: { cookie: me.cookie } })
		try {
			await proxied.api.todos.post({ title: 'Before the outage' })

			await proxy.stop()
			const add = await proxied.api.todos.post({ title: 'During the outage' })
			const listDuring = await proxied.api.todos.get()

			expect(add.status).toBe(503)
			expect(add.error?.value as unknown).toEqual(unavailable)
			expect(listDuring.status).toBe(503)

			await proxy.start()
			const after = await proxied.api.todos.post({ title: 'After the outage' })

			expect(after.status).toBe(201)
			expect((await list()).map(({ title }) => title)).toEqual(['After the outage', 'Before the outage'])
		} finally {
			await proxy.stop().catch(() => {})
			await proxiedDb.$client.close()
		}
	})
})

describe('Technical — Requirement: Readiness reflects the database', () => {
	test('Scenario: Database down', async () => {
		const proxy = await startDbProxy(testDb.url)
		const proxiedDb = createDb(proxy.url)
		const ready = () => treaty(createApp(proxiedDb)).api.health.ready.get()
		try {
			const up = await ready()
			await proxy.stop()
			const down = await ready()
			await proxy.start()
			const back = await ready()

			expect([up.status, down.status, back.status]).toEqual([200, 503, 200])
			expect(up.data).toEqual({ ready: true })
			expect(down.error?.value as unknown).toEqual({ ready: false, reason: 'The database is unavailable' })
			expect(back.data).toEqual({ ready: true })
		} finally {
			await proxy.stop().catch(() => {})
			await proxiedDb.$client.close()
		}
	})

	test('Requirement: Readiness reflects the database — not ready until migrated', async () => {
		const old = await createTestDb({ migrations: 3 })
		const oldDb = createDb(old.url)
		try {
			const { status, error } = await treaty(createApp(oldDb)).api.health.ready.get()

			expect(status).toBe(503)
			expect(error?.value as unknown).toEqual({ ready: false, reason: 'The database needs migrating' })
		} finally {
			await oldDb.$client.close()
			await old.drop()
		}
	})
})
