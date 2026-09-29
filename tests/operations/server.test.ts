import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { type Subprocess, SQL } from 'bun'
import { createTestDb } from '../support/test-db'

// Drives the documented production start command, `bun run start`.
const port = 8124
let first: Awaited<ReturnType<typeof createTestDb>>
let second: Awaited<ReturnType<typeof createTestDb>>

beforeAll(async () => {
	first = await createTestDb()
	second = await createTestDb()
})

afterAll(async () => {
	await first.drop()
	await second.drop()
})

const start = async (databaseUrl: string) => {
	const server = Bun.spawn(['bun', 'run', 'start'], {
		env: { ...process.env, PORT: String(port), DATABASE_URL: databaseUrl },
		stdout: 'ignore',
		stderr: 'pipe'
	})
	const deadline = Date.now() + 10_000
	while (Date.now() < deadline) {
		try {
			if ((await fetch(`http://localhost:${port}/api/todos`)).ok) return server
		} catch {}
		await Bun.sleep(100)
	}
	server.kill()
	throw new Error(`Server did not start: ${await new Response(server.stderr).text()}`)
}

const portIsFree = async () => {
	try {
		await fetch(`http://localhost:${port}/api/todos`)
		return false
	} catch {
		return true
	}
}

const stopWithin = async (server: Subprocess, signal: 'SIGINT' | 'SIGTERM', ms: number) => {
	const started = Date.now()
	server.kill(signal)
	await Promise.race([server.exited, Bun.sleep(ms)])
	return { exited: server.exitCode !== null || server.signalCode !== null, took: Date.now() - started }
}

describe('Operations — Requirement: Stops cleanly', () => {
	for (const signal of ['SIGTERM', 'SIGINT'] as const) {
		test(`Scenario: Stop and start again — ${signal}`, async () => {
			const server = await start(first.url)

			const stop = await stopWithin(server, signal, 3_000)

			expect(stop.exited).toBe(true)
			expect(await portIsFree()).toBe(true)
			const again = await start(first.url)
			expect((await fetch(`http://localhost:${port}/api/todos`)).status).toBe(200)
			again.kill('SIGTERM')
			await again.exited
		}, 20_000)
	}
})

describe('Operations — Requirement: Configured from the environment', () => {
	test('Scenario: Point at another database', async () => {
		const server = await start(second.url)
		await fetch(`http://localhost:${port}/api/todos`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ title: 'Stored in the second database' })
		})
		server.kill('SIGTERM')
		await server.exited

		const read = async (url: string) => {
			const sql = new SQL(url)
			const rows = await sql`select title from todos`
			await sql.close()
			return rows.map((row: { title: string }) => row.title)
		}
		expect(await read(second.url)).toEqual(['Stored in the second database'])
		expect(await read(first.url)).toEqual([])
	}, 20_000)
})
