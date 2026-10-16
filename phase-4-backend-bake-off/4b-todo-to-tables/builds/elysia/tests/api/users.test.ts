import { treaty } from '@elysiajs/eden'
import { SQL } from 'bun'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { runMigrations } from '../../src/server/migrate'
import { users } from '../../src/server/schema'
import { PASSWORD, signUp, uniqueEmail } from '../support/accounts'
import { createTestDb } from '../support/test-db'

let testDb: Awaited<ReturnType<typeof createTestDb>>
let db: Db
let app: ReturnType<typeof createApp>
let anonymous: ReturnType<typeof treaty<ReturnType<typeof createApp>>>

beforeAll(async () => {
	testDb = await createTestDb()
	db = createDb(testDb.url)
	app = createApp(db)
	anonymous = treaty(app)
})

afterAll(async () => {
	await db.$client.close()
	await testDb.drop()
})

const accountsWith = async (email: string) =>
	(await db.select().from(users).where(eq(users.email, email.toLowerCase()))).length

describe('Requirement: Sign up', () => {
	test('Scenario: Create an account', async () => {
		const email = uniqueEmail()

		const { data, status, response } = await anonymous.api.auth['sign-up'].post({ email, password: PASSWORD })

		expect(status).toBe(201)
		expect(data?.user.email).toBe(email)
		const cookie = response.headers.get('set-cookie')!.split(';')[0]
		const signedIn = treaty(app, { headers: { cookie } })
		expect((await signedIn.api.auth.me.get()).data?.user.email).toBe(email)
		expect((await signedIn.api.todos.get()).status).toBe(200)
	})

	test('Scenario: Email already used', async () => {
		const { email } = await signUp(app)

		const again = await anonymous.api.auth['sign-up'].post({ email, password: 'another password' })
		const otherCase = await anonymous.api.auth['sign-up'].post({ email: email.toUpperCase(), password: PASSWORD })

		const body: unknown = again.error?.value
		expect(again.status).toBe(409)
		expect(body).toEqual({ error: 'That email is already taken' })
		expect(again.response.headers.get('set-cookie')).toBeNull()
		expect(otherCase.status).toBe(409)
		expect(await accountsWith(email)).toBe(1)
	})
})

describe('Requirement: Sign in and out', () => {
	test('Scenario: Sign in', async () => {
		const { email } = await signUp(app)

		const { data, status, response } = await anonymous.api.auth['sign-in'].post({ email, password: PASSWORD })

		expect(status).toBe(200)
		expect(data?.user.email).toBe(email)
		const cookie = response.headers.get('set-cookie')!.split(';')[0]
		expect((await treaty(app, { headers: { cookie } }).api.todos.get()).status).toBe(200)
	})

	test('Scenario: Wrong password', async () => {
		const { email } = await signUp(app)

		const wrong = await anonymous.api.auth['sign-in'].post({ email, password: 'not my password' })
		const unknown = await anonymous.api.auth['sign-in'].post({ email: uniqueEmail(), password: PASSWORD })

		const body: unknown = wrong.error?.value
		expect(wrong.status).toBe(401)
		expect(body).toEqual({ error: 'Email or password is wrong' })
		expect(wrong.response.headers.get('set-cookie')).toBeNull()
		expect(unknown.status).toBe(401)
		expect(unknown.error?.value as unknown).toEqual({ error: 'Email or password is wrong' })
	})

	test('Requirement: Sign in and out — signing out ends the session', async () => {
		const { client } = await signUp(app)

		const { status } = await client.api.auth['sign-out'].post()

		expect(status).toBe(204)
		expect((await client.api.todos.get()).status).toBe(401)
		expect((await client.api.auth.me.get()).status).toBe(401)
	})
})

describe('Requirement: Signed-in use only', () => {
	test('Scenario: Not signed in — nothing can be changed either', async () => {
		const { client } = await signUp(app)
		const { data: todo } = await client.api.todos.post({ title: 'Buy milk' })

		const add = await anonymous.api.todos.post({ title: 'Sneaky' })
		const rename = await anonymous.api.todos({ id: todo!.id }).patch({ title: 'Sneaky', version: todo!.version })
		const remove = await anonymous.api.todos({ id: todo!.id }).delete()
		const forged = await treaty(app, { headers: { cookie: 'session=made-up' } }).api.todos.get()

		expect([add.status, rename.status, remove.status, forged.status]).toEqual([401, 401, 401, 401])
		expect((await client.api.todos.get()).data?.map(({ title }) => title)).toContain('Buy milk')
		expect((await client.api.todos.get()).data?.map(({ title }) => title)).not.toContain('Sneaky')
	})
})

describe('Requirement: Show who did what', () => {
	test('Scenario: Someone else changes my todo', async () => {
		const me = await signUp(app, uniqueEmail('me'))
		const them = await signUp(app, uniqueEmail('them'))
		const { data: todo } = await me.client.api.todos.post({ title: 'Buy milk' })

		await them.client.api.todos({ id: todo!.id }).patch({ title: 'Buy oat milk', version: todo!.version })

		const shown = (await me.client.api.todos.get()).data?.find(({ id }) => id === todo!.id)
		expect(shown?.title).toBe('Buy oat milk')
		expect(shown?.createdBy?.email).toBe(me.email)
		expect(shown?.updatedBy?.email).toBe(them.email)
	})

	test('Scenario: Todos from before accounts', async () => {
		// A database as change 01 left it, with todos in it, then upgraded.
		const old = await createTestDb({ migrations: 1 })
		const sql = new SQL(old.url)
		await sql`insert into todos (title, done) values ('Buy milk', true), ('Call Sam', false)`
		const before = await sql`select id, title, done, created_at from todos order by id`
		await runMigrations(old.url)
		const after = await sql`select id, title, done, created_at from todos order by id`
		await sql.close()

		const upgradedDb = createDb(old.url)
		try {
			const { client } = await signUp(createApp(upgradedDb))
			const { data } = await client.api.todos.get()

			expect(after).toEqual(before)
			expect(data?.map(({ title, done, createdBy, updatedBy }) => ({ title, done, createdBy, updatedBy }))).toEqual([
				{ title: 'Call Sam', done: false, createdBy: null, updatedBy: null },
				{ title: 'Buy milk', done: true, createdBy: null, updatedBy: null }
			])
		} finally {
			await upgradedDb.$client.close()
			await old.drop()
		}
	})
})

describe('Technical — Requirement: The API needs sign-in too', () => {
	test('Scenario: API without signing in', async () => {
		const { client } = await signUp(app)
		await client.api.todos.post({ title: 'Buy milk' })

		const { data, error, status } = await anonymous.api.todos.get()

		const body: unknown = error?.value
		expect(status).toBe(401)
		expect(body).toEqual({ error: 'Sign in first' })
		expect(data).toBeNull()
	})
})

describe('Technical — Requirement: Passwords are never exposed', () => {
	test('Scenario: Look for my password', async () => {
		const email = uniqueEmail()
		const password = 'my very own secret'
		// Eden has already read each body, so keep what it parsed along with the headers.
		const seen: string[] = []
		const keep = <T extends { data: unknown; error: { value: unknown } | null; response: Response }>(result: T) => {
			seen.push(JSON.stringify([result.data, result.error?.value, [...result.response.headers]]))
			return result
		}

		const { response } = keep(await anonymous.api.auth['sign-up'].post({ email, password }))
		const cookie = response.headers.get('set-cookie')!.split(';')[0]
		const client = treaty(app, { headers: { cookie } })
		keep(await client.api.auth.me.get())
		const { data: todo } = keep(await client.api.todos.post({ title: 'Buy milk' }))
		keep(await client.api.todos({ id: todo!.id }).patch({ done: true }))
		keep(await client.api.todos.get())
		keep(await anonymous.api.auth['sign-in'].post({ email, password }))
		keep(await anonymous.api.auth['sign-in'].post({ email, password: `${password}!` }))
		keep(await anonymous.api.auth['sign-up'].post({ email, password }))
		keep(await client.api.auth['sign-out'].post())

		expect(seen).toHaveLength(9)
		for (const each of seen) expect(each).not.toContain(password)
		const [stored] = await db.select().from(users).where(eq(users.email, email))
		expect(stored.passwordHash).not.toContain(password)
		expect(stored.passwordHash.startsWith('$argon2id$')).toBe(true)
	})
})
