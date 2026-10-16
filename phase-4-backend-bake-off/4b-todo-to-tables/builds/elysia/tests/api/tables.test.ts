import { BASIC } from '@hyperjump/json-schema/experimental'
import { validate as validateOpenApi31 } from '@hyperjump/json-schema/openapi-3-1'
import { validate as validateOpenApi } from '@readme/openapi-parser'
import { SQL } from 'bun'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createApp } from '../../src/server/app'
import { createDb, type Db } from '../../src/server/db'
import { signUp } from '../support/accounts'
import { createTestDb } from '../support/test-db'

// Change 07: tables people create, through the API (the browser does the same).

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

type Json = Record<string, any>
// A plain HTTP call, as any client would make it.
const call = async (method: string, path: string, body?: unknown, cookie = me.cookie) => {
	const response = await app.handle(
		new Request(`http://localhost${path}`, {
			method,
			headers: { 'content-type': 'application/json', cookie },
			body: body === undefined ? undefined : JSON.stringify(body)
		})
	)
	const text = await response.text()
	return { status: response.status, body: (text ? JSON.parse(text) : null) as Json }
}

let counter = 0
// A fresh module per test, so tests don't see each other's tables.
const newTable = async (columns: Json[], name = 'Suppliers') => {
	const module = `Purchasing ${++counter}`
	const { status, body } = await call('POST', '/api/tables', { name, module, columns })
	if (status !== 201) throw new Error(`Couldn't create the table: ${JSON.stringify(body)}`)
	return body
}
const add = async (table: Json, values: Json, flagged?: Json) => call('POST', table.path, { values, flagged })
const list = async (table: Json, query = '') => (await call('GET', `${table.path}${query}`)).body
const columnId = (table: Json, name: string) => table.columns.find((column: Json) => column.name === name).id
const sql = () => new SQL(testDb.url)

const suppliers = [
	{ name: 'Name', type: 'text', required: true },
	{ name: 'Rating', type: 'wholeNumber' },
	{ name: 'Active', type: 'yesNo' }
]

describe('Requirement: One designer, three ways in', () => {
	test('Scenario: Design a table on screen', async () => {
		const table = await newTable(suppliers)

		expect(table.name).toBe('Suppliers')
		expect(table.module.name).toBe(`Purchasing ${counter}`)
		expect(table.columns.map(({ name, type, required, unique }: Json) => ({ name, type, required, unique }))).toEqual([
			{ name: 'Name', type: 'text', required: true, unique: false },
			{ name: 'Rating', type: 'wholeNumber', required: false, unique: false },
			{ name: 'Active', type: 'yesNo', required: false, unique: false }
		])
		expect(table.titleColumnId).toBe(columnId(table, 'Name'))
		const listed = (await call('GET', '/api/tables')).body.find(({ id }: Json) => id === table.id)
		expect(listed.path).toBe(`/api/data/purchasing_${counter}/suppliers`)
		// Ready for rows.
		expect(await list(table)).toEqual({ records: [], total: 0 })
	})

	test('Requirement: One designer, three ways in — names are checked', async () => {
		const blank = await call('POST', '/api/tables', { name: ' ', module: 'Purchasing', columns: suppliers })
		const twice = await call('POST', '/api/tables', { name: 'X', module: 'Purchasing', columns: [{ name: 'Name', type: 'text' }, { name: 'name', type: 'text' }] })
		const noOptions = await call('POST', '/api/tables', { name: 'X', module: 'Purchasing', columns: [{ name: 'City', type: 'singleChoice' }] })
		const badType = await call('POST', '/api/tables', { name: 'X', module: 'Purchasing', columns: [{ name: 'A', type: 'varchar' }] })
		const badDefault = await call('POST', '/api/tables', { name: 'X', module: 'Purchasing', columns: [{ name: 'Rating', type: 'wholeNumber', defaultValue: 'lots' }] })

		expect([blank, twice, noOptions, badType, badDefault].map(({ status, body }) => [status, body.error])).toEqual([
			[422, "A table name can't be blank"],
			[422, 'There is already a column called "name"'],
			[422, '"City" needs at least one option'],
			[422, 'Unknown column type'],
			[422, 'The default for "Rating" is not a whole number']
		])
	})
})

describe('Technical — Requirement: Real tables in module schemas', () => {
	test('Scenario: Look in the database', async () => {
		const table = await newTable([
			...suppliers,
			{ name: 'Price', type: 'currency' },
			{ name: 'Since', type: 'date' },
			{ name: 'Tags', type: 'multipleChoice', settings: { options: [{ value: 'Local' }, { value: 'Export' }] } }
		])
		const db = sql()
		try {
			const columns = await db`
				select column_name, data_type, is_nullable from information_schema.columns
				where table_schema = ${table.module.schemaName} and table_name = 'suppliers' order by ordinal_position`
			expect(table.module.schemaName).toBe(`purchasing_${counter}`)
			expect(columns.map(({ column_name, data_type }: Json) => `${column_name} ${data_type}`)).toEqual([
				'id bigint',
				'created_at timestamp with time zone',
				'created_by bigint',
				'modified_at timestamp with time zone',
				'modified_by bigint',
				'version integer',
				'flagged_values jsonb',
				'request_id uuid',
				'name text',
				'rating bigint',
				'active boolean',
				'price numeric',
				'since date',
				'tags ARRAY'
			])
			// Real constraints: Name is required, Tags only takes its options.
			const refusal = (statement: string) => db.unsafe(statement).then(() => 'accepted', (error: Error) => error.message)
			const name = columnId(table, 'Name')
			const tags = columnId(table, 'Tags')
			expect(await refusal(`insert into ${table.module.schemaName}.suppliers (rating) values (1)`)).toBe(
				`new row for relation "suppliers" violates check constraint "t${table.id}_c${name}_required"`
			)
			expect(await refusal(`insert into ${table.module.schemaName}.suppliers (name, tags) values ('A', '{Other}')`)).toBe(
				`new row for relation "suppliers" violates check constraint "t${table.id}_c${tags}_type"`
			)
			// Other tools can read it directly.
			const added = await add(table, { name: 'Acme Traders', rating: 4, active: true, price: '₹1,20,000.50', since: '12/03/2019', tags: ['Local'] })
			expect([added.status, added.body.error]).toEqual([201, undefined])
			const [row] = await db.unsafe(`select name, rating::int as rating, active, price::text, since::text, tags from ${table.module.schemaName}.suppliers`)
			expect(row).toEqual({ name: 'Acme Traders', rating: 4, active: true, price: '120000.50', since: '2019-03-12', tags: ['Local'] })
		} finally {
			await db.close()
		}
	})
})

describe('Technical — Requirement: Every table has an API', () => {
	test('Scenario: Use a new table through the API', async () => {
		const table = await newTable(suppliers)
		const doc = (await call('GET', '/api/openapi/json')).body

		// Only what the document says: the paths, and what a record's values are.
		const base = `/api/data/${table.module.schemaName}/suppliers`
		const listOp = doc.paths[base].get
		const addOp = doc.paths[base].post
		expect([listOp.summary, addOp.summary]).toEqual([`List Suppliers (Purchasing ${counter})`, `Add a record to Suppliers (Purchasing ${counter})`])
		const input = doc.components.schemas[addOp.requestBody.content['application/json'].schema.properties.values.$ref.split('/').pop()]
		expect(Object.keys(input.properties)).toEqual(['name', 'rating', 'active'])
		expect(input.required).toEqual(['name'])
		expect(input.properties.rating.type).toEqual(['integer', 'null'])
		// Every list parameter the server takes is published.
		expect(listOp.parameters.map(({ name }: Json) => name)).toEqual(['filter', 'sort', 'q', 'timeZone', 'limit', 'offset'])

		const added = await call('POST', base, { values: { name: 'Acme Traders', rating: 4, active: true } })
		const listed = await call('GET', base)

		expect(added.status).toBe(201)
		expect(listed.body.total).toBe(1)
		expect(listed.body.records.map(({ values }: Json) => values)).toEqual([{ name: 'Acme Traders', rating: 4, active: true }])
		expect((await call('GET', `${base}/${added.body.id}`)).body.title).toBe('Acme Traders')
		// Still valid OpenAPI 3.1, with the table in it.
		const checked = await validateOpenApi31('https://spec.openapis.org/oas/3.1/schema-base', structuredClone(doc), BASIC)
		expect(checked.valid).toBe(true)
		expect(await validateOpenApi(structuredClone(doc) as never)).toEqual({ valid: true, warnings: [], specification: 'OpenAPI' })
	})

	test('Requirement: Every table has an API — bad values are 422s that name the column, never 500s', async () => {
		const table = await newTable([...suppliers, { name: 'Email', type: 'email', unique: true }])
		await add(table, { name: 'Acme', email: 'ops@acme.in' })
		const cases = await Promise.all([
			add(table, { rating: 4 }),
			add(table, { name: 'B', rating: 'n/a' }),
			add(table, { name: 'B', email: 'ops@acme.in' }),
			add(table, { name: 'B', colour: 'red' }),
			call('GET', `${table.path}?filter=${encodeURIComponent('[{"column":"rating","op":"contains","value":"4"}]')}`),
			call('GET', `${table.path}?filter=nope`),
			call('GET', `${table.path}?filter=${encodeURIComponent('{}')}`),
			call('GET', `${table.path}?filter=${encodeURIComponent('[{"op":"is"}]')}`),
			call('GET', `${table.path}?sort=${encodeURIComponent('{}')}`),
			call('GET', `${table.path}?sort=${encodeURIComponent('[{"column":"rating","direction":"sideways"}]')}`),
			call('GET', `${table.path}/2.5`),
			call('GET', `${table.path}/999999`),
			call('GET', '/api/data/nowhere/nothing')
		])
		expect(cases.map(({ status, body }) => [status, body.error])).toEqual([
			[422, 'Name is required'],
			[422, 'Rating is not a whole number'],
			[422, 'Email must be unique: "ops@acme.in" is already used'],
			[422, 'Unknown column "colour"'],
			[422, '"Rating" can\'t be filtered with "contains"'],
			[422, 'filter must be JSON'],
			[422, 'filter must be a JSON list of {"column", "op", "value"}'],
			[422, 'filter must be a JSON list of {"column", "op", "value"}'],
			[422, 'sort must be a JSON list of {"column", "direction": "asc" or "desc"}'],
			[422, 'sort must be a JSON list of {"column", "direction": "asc" or "desc"}'],
			[422, 'Record id must be a whole number'],
			[404, 'Record not found'],
			[404, 'Table not found']
		])
	})
})

describe('Technical — many tables', () => {
	test('Technical — listing many tables at once answers every request (tables and columns load in two queries)', async () => {
		for (let n = 0; n < 60; n++) await newTable([{ name: 'Name', type: 'text' }], `Many ${n}`)
		const answered = await Promise.race([
			Promise.all(Array.from({ length: 40 }, (_, n) => call('GET', n % 2 ? '/api/todos' : '/api/tables'))).then((calls) => calls.map(({ status }) => status)),
			new Promise((resolve) => setTimeout(() => resolve('timed out'), 10000))
		])
		expect(answered).toEqual(Array(40).fill(200))
	}, 60000)
})

describe('Rules at a glance: never lose or silently change a value (the API)', () => {
	// JSON text exactly as a client sends it: JSON.stringify would round first.
	const sendText = async (method: string, path: string, text: string) => {
		const response = await app.handle(new Request(`http://localhost${path}`, { method, headers: { 'content-type': 'application/json', cookie: me.cookie }, body: text }))
		return { status: response.status, body: (await response.json()) as Json }
	}

	test('Rules at a glance — a JSON number is kept exactly or refused, never rounded (F6, D77)', async () => {
		const table = await newTable([
			{ name: 'Name', type: 'text' },
			{ name: 'Count', type: 'wholeNumber' },
			{ name: 'Share', type: 'number' },
			{ name: 'Price', type: 'currency' }
		])
		const exact = await sendText('POST', table.path, '{"values":{"name":"A","count":9007199254740991,"share":0.123456789012345,"price":12.30}}')
		expect([exact.status, exact.body.values]).toEqual([201, { name: 'A', count: 9007199254740991, share: 0.123456789012345, price: 12.3 }])
		const cases = await Promise.all([
			sendText('POST', table.path, '{"values":{"name":"B","count":12345678901234567}}'),
			sendText('POST', table.path, '{"values":{"name":"B","share":0.12345678901234567}}'),
			sendText('POST', table.path, '{"values":{"name":"B","share":1.2345678901234567}}'),
			sendText('POST', table.path, '{"values":{"name":"B","price":12.345}}'),
			sendText('PATCH', `${table.path}/${exact.body.id}`, '{"values":{"share":0.12345678901234567}}'),
			sendText(
				'POST',
				`/api/tables/${table.id}/import`,
				'{"rows":[["C",0.12345678901234567]],"rowNumbers":[2],"mapping":[{"source":0,"column":"name"},{"source":1,"column":"share"}],"mode":"add","dryRun":true}'
			)
		])
		expect(cases.map(({ status, body }) => [status, body.error ?? body.failed])).toEqual([
			[422, 'Count is too large'],
			[422, "Share has more than 15 significant digits, so it can't be kept exactly"],
			[422, "Share has more than 15 significant digits, so it can't be kept exactly"],
			[422, 'Price has more than 2 decimal places'],
			[422, "Share has more than 15 significant digits, so it can't be kept exactly"],
			[200, [{ row: 2, reason: 'Share: "0.12345678901234567" has more than 15 significant digits, so it can\'t be kept exactly' }]]
		])
		// And the one that was saved is unchanged.
		expect((await list(table)).records.map(({ values }: Json) => values)).toEqual([{ name: 'A', count: 9007199254740991, share: 0.123456789012345, price: 12.3 }])
	})
})

describe('Rules at a glance: a value of the wrong shape is refused, never changed (F9)', () => {
	const sendText = async (method: string, path: string, text: string) => {
		const response = await app.handle(new Request(`http://localhost${path}`, { method, headers: { 'content-type': 'application/json', cookie: me.cookie }, body: text }))
		return { status: response.status, body: (await response.json()) as Json }
	}

	test('Rules at a glance — a JSON value that its column can\'t hold as sent is a 422 naming the column', async () => {
		const table = await newTable([
			{ name: 'Name', type: 'text' },
			{ name: 'Share', type: 'number' },
			{ name: 'Tags', type: 'multipleChoice', settings: { options: [{ value: 'a' }, { value: 'b' }] } },
			{ name: 'Active', type: 'yesNo' },
			{ name: 'Since', type: 'date' }
		])
		const cases = await Promise.all([
			sendText('POST', table.path, '{"values":{"name":{"a":1}}}'),
			sendText('POST', table.path, '{"values":{"name":["a","b"]}}'),
			sendText('POST', table.path, '{"values":{"share":[1]}}'),
			sendText('POST', table.path, '{"values":{"tags":[["a"],"b"]}}'),
			sendText('POST', table.path, '{"values":{"share":1e-400}}'),
			sendText('POST', table.path, '{"values":{"share":1e400}}'),
			sendText('POST', table.path, '{"values":{"active":{"yes":true}}}'),
			sendText('POST', table.path, '{"values":{"since":[2026,3,15]}}'),
			sendText('POST', table.path, `{"values":{"name":"${'x'.repeat(10001)}"}}`)
		])
		expect(cases.map(({ status, body }) => [status, body.error, body.column])).toEqual([
			[422, 'Name is an object, not text', 'name'],
			[422, 'Name is a list, not text', 'name'],
			[422, 'Share is a list, not a number', 'share'],
			[422, 'Tags has a list inside the list', 'tags'],
			[422, 'Share is too small to keep exactly', 'share'],
			[422, 'Share is too large', 'share'],
			[422, 'Active is an object, not yes or no', 'active'],
			[422, 'Since is a list, not a date', 'since'],
			[422, 'Name is too long (at most 10,000 characters)', 'name']
		])
		// Exponents are read exactly; a list of options is still fine.
		const fine = await sendText('POST', table.path, '{"values":{"name":"A","share":1.5e3,"tags":["b","a"]}}')
		expect([fine.status, fine.body.values]).toEqual([201, { name: 'A', share: 1500, tags: ['b', 'a'], active: null, since: null }])
		expect((await list(table)).total).toBe(1)
	})

	test('Technical — the body of a write is a JSON object', async () => {
		const table = await newTable([{ name: 'Name', type: 'text' }])
		const created = await add(table, { name: 'A' })
		const cases = await Promise.all([
			sendText('POST', table.path, '[1,2]'),
			sendText('POST', table.path, '"hello"'),
			sendText('POST', table.path, '42'),
			sendText('POST', table.path, 'null'),
			sendText('POST', table.path, '{"values":["A"]}'),
			sendText('POST', table.path, '{"values":{"name":"B"},"flagged":["x"]}'),
			sendText('PATCH', `${table.path}/${created.body.id}`, '[1]'),
			sendText('POST', '/api/tables', '[]')
		])
		for (const { status, body } of cases) expect([status, body.error]).toEqual([422, 'The request body, and its values, must be JSON objects'])
		expect((await list(table)).total).toBe(1)
	})

	test('Technical — a request over 64 MB is a 413 with a plain message', async () => {
		const response = await app.handle(
			new Request('http://localhost/api/tables', {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'content-length': String(64 * 1024 * 1024 + 1), cookie: me.cookie },
				body: '{}'
			})
		)
		expect([response.status, (await response.json()).error]).toEqual([413, 'The request is too large: at most 64 MB'])
	})

	test('Technical — a body sent without its length is a 411 (its size can\'t be checked first)', async () => {
		const response = await app.handle(
			new Request('http://localhost/api/tables', {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'transfer-encoding': 'chunked', cookie: me.cookie },
				body: '{}'
			})
		)
		expect([response.status, (await response.json()).error]).toEqual([411, 'Send the request body with its length (Content-Length)'])
	})
})

describe('Requirement: Import from Excel — a new table and its rows (F11)', () => {
	const tableNames = async () => ((await call('GET', '/api/tables')).body as Json[]).map(({ name, module }) => `${module.name}/${name}`)

	test('Requirement: Import from Excel — a table is created with its rows in one step, or not at all', async () => {
		const module = `Sales F11 ${++counter}`
		const made = await call('POST', '/api/tables', {
			name: 'Orders',
			module,
			columns: [
				{ name: 'Code', type: 'text', required: true },
				{ name: 'Qty', type: 'wholeNumber' }
			],
			import: { rows: [['A1', 3], ['A2', 'lots'], ['A3', 5]], rowNumbers: [2, 3, 4], sources: [0, 1], timeZone: 'Asia/Kolkata' }
		})
		expect([made.status, made.body.imported]).toEqual([201, { added: 2, failed: [{ row: 3, reason: 'Qty: "lots" is not a whole number' }] }])
		expect((await list(made.body)).records.map(({ values }: Json) => [values.code, values.qty])).toEqual([
			['A1', 3],
			['A3', 5]
		])

		// Over the limit: refused with a plain reason, and no empty table is left behind.
		const before = await tableNames()
		const rows = Array.from({ length: 50001 }, (_, n) => [`B${n}`])
		const tooMany = await call('POST', '/api/tables', {
			name: 'Big',
			module,
			columns: [{ name: 'Code', type: 'text' }],
			import: { rows, rowNumbers: rows.map((_, n) => n + 2), sources: [0] }
		})
		expect([tooMany.status, tooMany.body.error]).toEqual([422, 'At most 50,000 rows can be imported at once; this file has 50,001'])
		expect(await tableNames()).toEqual(before)
		// The same on an existing table's import.
		const into = await call('POST', `/api/tables/${made.body.id}/import`, { rows, rowNumbers: rows.map((_, n) => n + 2), mapping: [{ source: 0, column: 'code' }], mode: 'add', dryRun: true })
		expect([into.status, into.body.error]).toEqual([422, 'At most 50,000 rows can be imported at once; this file has 50,001'])
	}, 30000)
})

describe('Technical — bad input is a 4xx', () => {
	test('Technical — an unknown time zone is a 422', async () => {
		const table = await newTable([...suppliers, { name: 'Visit', type: 'dateTime' }])
		const cases = await Promise.all([
			call('GET', `${table.path}?timeZone=Mars%2FOlympus`),
			call('POST', `/api/tables/${table.id}/import`, { rows: [['Acme']], rowNumbers: [2], mapping: [{ source: 0, column: 'name' }], mode: 'add', timeZone: 'Mars/Olympus', dryRun: true })
		])
		expect(cases.map(({ status, body }) => [status, body.error])).toEqual([
			[422, '"Mars/Olympus" is not a time zone'],
			[422, '"Mars/Olympus" is not a time zone']
		])
		// A real one is used for "is" a day: 20:00 UTC on the 15th is the 16th in India.
		await add(table, { name: 'Late', visit: '2026-03-15T20:00:00Z' })
		const onDay = async (zone: string) =>
			(await list(table, `?timeZone=${encodeURIComponent(zone)}&filter=${encodeURIComponent(JSON.stringify([{ column: 'visit', op: 'is', value: '16/03/2026' }]))}`)).total
		expect([await onDay('Asia/Kolkata'), await onDay('UTC')]).toEqual([1, 0])
	})

	test('Technical — a NUL character anywhere is a 422 with a plain message, never a 500', async () => {
		const table = await newTable(suppliers)
		const created = await add(table, { name: 'Acme' })
		const nul = 'Bolt\u0000'
		const cases = await Promise.all([
			add(table, { name: nul }),
			call('PATCH', `${table.path}/${created.body.id}`, { values: { name: nul } }),
			add(table, { name: 'B' }, { rating: nul }),
			call('POST', '/api/tables', { name: nul, module: 'Purchasing NUL', columns: [{ name: 'Name', type: 'text' }] }),
			call('POST', `/api/tables/${table.id}/import`, {
				rows: [[nul]],
				rowNumbers: [2],
				mapping: [{ source: 0, column: 'name' }],
				mode: 'add',
				dryRun: false
			}),
			call('POST', `/api/tables/${table.id}/records/${created.body.id}/comments`, { body: nul }),
			call('GET', `${table.path}?q=${encodeURIComponent(nul)}`),
			call('GET', `${table.path}?filter=${encodeURIComponent(JSON.stringify([{ column: 'name', op: 'is', value: nul }]))}`),
			call('GET', `/api/data/${encodeURIComponent(nul)}/suppliers`),
			call('GET', `/api/data/purch%00asing/suppliers`),
			call('GET', `${table.path.replace(/\/[^/]+$/, '/sup%00pliers')}`),
			call('POST', `/api/data/purch%00asing/suppliers`, { values: { name: 'X' } }),
		])
		for (const { status, body } of cases) expect([status, body.error]).toEqual([422, "Text can't contain the NUL character (\\0)"])
		// A record id is a number first of all.
		const id = await call('GET', `${table.path}/1%00`)
		expect([id.status, id.body.error]).toEqual([422, 'Record id must be a whole number'])
		// Nothing was written.
		expect((await list(table)).total).toBe(1)
	})
})

describe('Requirement: Change a table without losing data', () => {
	test("Scenario: Change a column's type", async () => {
		const table = await newTable([
			{ name: 'Name', type: 'text', required: true },
			{ name: 'Rating', type: 'text' }
		])
		for (const [name, rating] of [
			['Acme', '4'],
			['Balaji', 'n/a'],
			['Kovai', '5'],
			['Madurai', 'n/a'],
			['Salem', '']
		])
			await add(table, { name, rating })
		const rating = columnId(table, 'Rating')

		const rehearsal = await call('PATCH', `/api/tables/${table.id}/columns/${rating}`, { type: 'wholeNumber', dryRun: true })

		expect(rehearsal.status).toBe(200)
		expect(rehearsal.body.conversion.converts).toBe(2)
		expect(rehearsal.body.conversion.flags.map(({ title, value, reason }: Json) => ({ title, value, reason }))).toEqual([
			{ title: 'Balaji', value: 'n/a', reason: 'is not a whole number' },
			{ title: 'Madurai', value: 'n/a', reason: 'is not a whole number' }
		])
		// Nothing changed yet.
		expect(rehearsal.body.table.columns.find(({ id }: Json) => id === rating).type).toBe('text')
		expect((await list(table)).records.map(({ values }: Json) => values.rating)).toEqual(['4', 'n/a', '5', 'n/a', null])

		// Keep them flagged.
		const applied = await call('PATCH', `/api/tables/${table.id}/columns/${rating}`, { type: 'wholeNumber' })
		expect(applied.body.conversion.flags.length).toBe(2)
		const after = (await list(table)).records
		expect(after.map(({ values, flagged }: Json) => [values.rating, flagged.rating ?? null])).toEqual([
			[4, null],
			[null, 'n/a'],
			[5, null],
			[null, 'n/a'],
			[null, null]
		])
		// Fixing a flagged value clears its flag.
		const balaji = after[1]
		const fixed = await call('PATCH', `${table.path}/${balaji.id}`, { values: { rating: 3 }, version: balaji.version })
		expect([fixed.body.values.rating, fixed.body.flagged]).toEqual([3, {}])
		// And back to text keeps every value, including the flagged one.
		await call('PATCH', `/api/tables/${table.id}/columns/${rating}`, { type: 'text' })
		expect((await list(table)).records.map(({ values }: Json) => values.rating)).toEqual(['4', '3', '5', 'n/a', null])
	})

	test('Requirement: Change a table without losing data — rename, move, add, remove', async () => {
		const table = await newTable(suppliers)
		await add(table, { name: 'Acme', rating: 4, active: true })
		const rating = columnId(table, 'Rating')

		const renamed = await call('PATCH', `/api/tables/${table.id}/columns/${rating}`, { name: 'Score' })
		expect(renamed.body.table.columns.map(({ name, dbName }: Json) => `${name}:${dbName}`)).toEqual(['Name:name', 'Score:score', 'Active:active'])
		expect((await list(table)).records[0].values).toEqual({ name: 'Acme', score: 4, active: true })

		const moved = await call('PATCH', `/api/tables/${table.id}/columns/${rating}`, { position: 2 })
		expect(moved.body.table.columns.map(({ name }: Json) => name)).toEqual(['Name', 'Active', 'Score'])

		const requiredNoDefault = await call('POST', `/api/tables/${table.id}/columns`, { name: 'City', type: 'text', required: true })
		expect([requiredNoDefault.status, requiredNoDefault.body.error]).toEqual([422, '"City" is required, so its 1 existing record need a default value'])
		const withDefault = await call('POST', `/api/tables/${table.id}/columns`, { name: 'City', type: 'text', required: true, defaultValue: 'Chennai' })
		expect(withDefault.status).toBe(201)
		expect((await list(table)).records[0].values.city).toBe('Chennai')

		const rehearsal = await call('DELETE', `/api/tables/${table.id}/columns/${rating}?dryRun=true`)
		expect(rehearsal.body).toEqual({ column: 'Score', values: 1, removed: false })
		const unconfirmed = await call('DELETE', `/api/tables/${table.id}/columns/${rating}`)
		expect([unconfirmed.status, unconfirmed.body.error]).toEqual([422, 'Type the column\'s name, "Score", to remove it and its 1 value(s)'])
		const removed = await call('DELETE', `/api/tables/${table.id}/columns/${rating}?confirm=Score`)
		expect(removed.body).toEqual({ column: 'Score', values: 1, removed: true })
		expect((await list(table)).records[0].values).toEqual({ name: 'Acme', active: true, city: 'Chennai' })
	})

	test('Requirement: Change a table without losing data — required and unique name what breaks them', async () => {
		const table = await newTable([
			{ name: 'Name', type: 'text' },
			{ name: 'Code', type: 'text' }
		])
		await add(table, { name: 'A', code: 'X1' })
		await add(table, { name: 'B', code: 'X1' })
		await add(table, { code: 'X2' })

		const unique = await call('PATCH', `/api/tables/${table.id}/columns/${columnId(table, 'Code')}`, { unique: true })
		const required = await call('PATCH', `/api/tables/${table.id}/columns/${columnId(table, 'Name')}`, { required: true })

		expect([unique.status, unique.body.error]).toEqual([422, '"Code" can\'t be unique: "X1" is used more than once'])
		expect([required.status, required.body.error]).toEqual([422, '"Name" can\'t be required: 1 record(s) have no value'])
	})
})

describe('Requirement: Saves never overwrite someone else\'s change', () => {
	test('Scenario: Two people edit one record', async () => {
		const table = await newTable(suppliers)
		const { body: acme } = await add(table, { name: 'Acme', rating: 4 })

		const samSaves = await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 3 }, version: acme.version }, sam.cookie)
		const mine = await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 5 }, version: acme.version })

		expect(samSaves.status).toBe(200)
		expect(mine.status).toBe(409)
		expect(mine.body.error).toBe('Someone else changed this record since you loaded it')
		expect([mine.body.current.values.rating, mine.body.current.modifiedBy.email]).toEqual([3, sam.email])
		// Keep mine: save again on the current version.
		const keep = await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 5 }, version: mine.body.current.version })
		expect([keep.status, keep.body.values.rating]).toEqual([200, 5])
	})
})

describe('Requirement: Edit like a spreadsheet', () => {
	test('Requirement: Edit like a spreadsheet — a value that doesn\'t fit is kept, flagged, never dropped', async () => {
		const table = await newTable([...suppliers, { name: 'Since', type: 'date' }])

		const added = await add(table, { name: 'Kovai' }, { rating: 'n/a', since: '31/02/2020', active: 'yes' })

		expect(added.status).toBe(201)
		// "yes" fits Yes/No, so it's a value; the others stay as typed, flagged.
		expect([added.body.values, added.body.flagged]).toEqual([
			{ name: 'Kovai', rating: null, active: true, since: null },
			{ rating: 'n/a', since: '31/02/2020' }
		])
		const db = sql()
		const [row] = await db.unsafe(`select rating, flagged_values from ${table.module.schemaName}.suppliers`)
		await db.close()
		expect(row.rating).toBeNull()
		expect(Object.values(row.flagged_values)).toEqual(['n/a', '31/02/2020'])
	})

	test('Scenario: Undo', async () => {
		const table = await newTable(suppliers)
		const { body: acme } = await add(table, { name: 'Acme', rating: 4 })
		const changed = await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 5 }, version: acme.version })

		// Undo is saving the old value back, on the version I have now.
		const undone = await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 4 }, version: changed.body.version })

		expect([undone.status, undone.body.values.rating]).toEqual([200, 4])
		expect((await call('GET', `${table.path}/${acme.id}`)).body.values.rating).toBe(4)
	})
})

describe('Requirement: Filter, sort, hide and search', () => {
	test('Scenario: Arrange a table', async () => {
		const table = await newTable([...suppliers, { name: 'Phone', type: 'phone' }])
		for (const [name, rating, active] of [
			['Acme', 4, true],
			['Balaji', 5, true],
			['Kovai', 5, false],
			['Madurai', 3, true],
			['Salem', 4, true]
		] as const)
			await add(table, { name, rating, active, phone: '+91 44 2345 6789' })
		const arrangement = {
			filters: [{ column: 'active', op: 'isYes' }],
			sorts: [
				{ column: 'rating', direction: 'desc' },
				{ column: 'name', direction: 'asc' }
			],
			hidden: ['phone']
		}
		const query = `?filter=${encodeURIComponent(JSON.stringify(arrangement.filters))}&sort=${encodeURIComponent(JSON.stringify(arrangement.sorts))}`

		const shown = await list(table, query)
		const saved = await call('PUT', `/api/tables/${table.id}/view`, arrangement)

		expect(shown.records.map(({ values }: Json) => `${values.name} ${values.rating}`)).toEqual(['Balaji 5', 'Acme 4', 'Salem 4', 'Madurai 3'])
		expect(shown.total).toBe(4)
		expect(saved.status).toBe(200)
		// Remembered for me, and only me.
		expect((await call('GET', `/api/tables/${table.id}/view`)).body).toEqual(arrangement)
		expect((await call('GET', `/api/tables/${table.id}/view`, undefined, sam.cookie)).body).toEqual({})
		// Search looks in every column.
		expect((await list(table, '?q=madu')).records.map(({ values }: Json) => values.name)).toEqual(['Madurai'])
	})

	test('Requirement: Filter, sort, hide and search — operators by type', async () => {
		const options = { options: [{ value: 'Chennai' }, { value: 'Madurai' }, { value: 'Salem' }] }
		const table = await newTable([
			{ name: 'Name', type: 'text' },
			{ name: 'City', type: 'singleChoice', settings: options },
			{ name: 'Since', type: 'date' },
			{ name: 'Price', type: 'currency' }
		])
		await add(table, { name: 'Acme', city: 'Chennai', since: '2019-03-12', price: 100 })
		await add(table, { name: 'Balaji', city: 'Madurai', since: '2021-07-01', price: 250.5 })
		await add(table, { name: 'Kovai', since: '2016-11-15', price: 99.99 })
		const names = async (filters: Json[]) => (await list(table, `?filter=${encodeURIComponent(JSON.stringify(filters))}`)).records.map(({ values }: Json) => values.name)

		expect(await names([{ column: 'city', op: 'isAnyOf', value: ['Chennai', 'Madurai'] }])).toEqual(['Acme', 'Balaji'])
		expect(await names([{ column: 'city', op: 'isEmpty' }])).toEqual(['Kovai'])
		expect(await names([{ column: 'since', op: 'before', value: '01/01/2020' }])).toEqual(['Acme', 'Kovai'])
		expect(await names([{ column: 'price', op: 'gte', value: '100' }])).toEqual(['Acme', 'Balaji'])
		expect(await names([{ column: 'name', op: 'contains', value: 'LA' }])).toEqual(['Balaji'])
	})
})

describe('Requirement: A form for every record', () => {
	test('Scenario: Comment on a record', async () => {
		const table = await newTable(suppliers)
		const { body: acme } = await add(table, { name: 'Acme', rating: 5 })
		await call('PATCH', `${table.path}/${acme.id}`, { values: { rating: 4 }, version: acme.version }, sam.cookie)

		const comment = await call('POST', `/api/tables/${table.id}/records/${acme.id}/comments`, { body: 'Called about delays' })
		const activity = (await call('GET', `/api/tables/${table.id}/records/${acme.id}/activity`)).body

		expect(comment.status).toBe(201)
		expect(activity.map(({ kind, by, body, changes }: Json) => ({ kind, by, body, changes }))).toEqual([
			{ kind: 'comment', by: me.email, body: 'Called about delays', changes: [] },
			{ kind: 'changed', by: sam.email, body: null, changes: [{ column: 'Rating', from: '5', to: '4' }] },
			{ kind: 'created', by: me.email, body: null, changes: [{ column: 'Name', from: '', to: 'Acme' }, { column: 'Rating', from: '', to: '5' }] }
		])
		expect(Date.now() - Date.parse(activity[0].at)).toBeLessThan(60_000)
	})
})

describe('Requirement: Import from Excel', () => {
	test('Scenario: Import a supplier list', async () => {
		const table = await newTable([
			{ name: 'Supplier name', type: 'text', required: true },
			{ name: 'City', type: 'text' },
			{ name: 'Active', type: 'yesNo' },
			{ name: 'GSTIN', type: 'text' },
			{ name: 'Turnover', type: 'number' }
		])
		// 120 rows under a header in row 1; three turnovers aren't numbers.
		const rows = Array.from({ length: 120 }, (_, n) => [
			`Supplier ${n + 1}`,
			['Chennai', 'Madurai'][n % 2],
			n % 3 ? 'Yes' : 'No',
			`33AAACA${String(n).padStart(4, '0')}F1Z5`,
			[17, 42, 99].includes(n) ? 'n/a' : String(1000 + n)
		])
		const request: Json = {
			rows,
			rowNumbers: rows.map((_, n) => n + 2),
			mapping: [0, 1, 2, 3, 4].map((source) => ({ source, column: table.columns[source].dbName })),
			mode: 'add'
		}

		const dryRun = await call('POST', `/api/tables/${table.id}/import`, { ...request, dryRun: true })
		expect(dryRun.body).toEqual({
			added: 117,
			updated: 0,
			unchanged: 0,
			failed: [
				{ row: 19, reason: 'Turnover: "n/a" is not a number' },
				{ row: 44, reason: 'Turnover: "n/a" is not a number' },
				{ row: 101, reason: 'Turnover: "n/a" is not a number' }
			],
			unmatched: [],
			dryRun: true
		})
		expect((await list(table)).total).toBe(0)

		const imported = await call('POST', `/api/tables/${table.id}/import`, { ...request, dryRun: false })

		expect({ ...imported.body, dryRun: true } as Json).toEqual(dryRun.body)
		const all = await list(table, '?limit=500')
		expect(all.total).toBe(117)
		expect(all.records[0].values).toEqual({ supplier_name: 'Supplier 1', city: 'Chennai', active: false, gstin: '33AAACA0000F1Z5', turnover: 1000 })
	})

	test('Requirement: Import from Excel — required, unique and links are checked row by row', async () => {
		const cities = await newTable([{ name: 'City', type: 'text', required: true }], 'Cities')
		await add(cities, { city: 'Chennai' })
		const table = await newTable([
			{ name: 'Name', type: 'text', required: true },
			{ name: 'Code', type: 'text', unique: true },
			{ name: 'City', type: 'link', settings: { linkTableId: cities.id } }
		])
		await add(table, { name: 'Existing', code: 'C1' })
		const rows = [
			['Acme', 'C2', 'chennai'],
			['', 'C3', ''],
			['Balaji', 'C1', ''],
			['Kovai', 'C2', ''],
			['Madurai', 'C5', 'Atlantis']
		]

		const result = await call('POST', `/api/tables/${table.id}/import`, {
			rows: rows as unknown,
			rowNumbers: [4, 5, 6, 7, 8],
			mapping: [0, 1, 2].map((source) => ({ source, column: table.columns[source].dbName })),
			mode: 'add',
			dryRun: false
		} as Json)

		expect(result.body.added).toBe(1)
		expect(result.body.failed).toEqual([
			{ row: 5, reason: 'Name is required' },
			{ row: 6, reason: 'Code "C1" is already used' },
			{ row: 7, reason: 'Code "C2" is also in row 4' },
			{ row: 8, reason: 'City: "Atlantis" is not a record in Cities' }
		])
		const acme = (await list(table, `?q=acme`)).records[0]
		expect([acme.values.city, acme.links.city]).toEqual([1, 'Chennai'])
	})
})

describe('Requirement: Import into an existing table', () => {
	test('Scenario: Update prices', async () => {
		const table = await newTable(
			[
				{ name: 'Code', type: 'text', required: true, unique: true },
				{ name: 'Product', type: 'text' },
				{ name: 'Price', type: 'currency' }
			],
			'Products'
		)
		for (const [code, product, price] of [
			['P1', 'Pump', 100],
			['P2', 'Valve', 50],
			['P3', 'Pipe', 10]
		] as const)
			await add(table, { code, product, price })

		const result = await call('POST', `/api/tables/${table.id}/import`, {
			// The file has codes and new prices; a blank price leaves it alone.
			rows: [
				['P1', '120'],
				['P2', ''],
				['P9', '75'],
				['P3', '10']
			],
			rowNumbers: [2, 3, 4, 5],
			mapping: [
				{ source: 0, column: 'code' },
				{ source: 1, column: 'price' }
			],
			mode: 'update',
			matchOn: 'code',
			dryRun: false
		})

		expect(result.body).toEqual({ added: 0, updated: 1, unchanged: 2, failed: [], unmatched: [{ row: 4, value: 'P9' }], dryRun: false })
		expect((await list(table)).records.map(({ values }: Json) => values)).toEqual([
			{ code: 'P1', product: 'Pump', price: 120 },
			{ code: 'P2', product: 'Valve', price: 50 },
			{ code: 'P3', product: 'Pipe', price: 10 }
		])
	})
})
