import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { Elysia, t } from 'elysia'
import type { Db } from './db'
import { migrationsFolder } from './migrate'

const Readiness = t.Object({ ready: t.Boolean(), reason: t.Optional(t.String()) })

// Ready only when the database answers and has every migration this build ships.
export const healthRoutes = (db: Db) => {
	const newestMigration = readMigrationFiles({ migrationsFolder }).at(-1)?.hash

	return new Elysia({ detail: { tags: ['Operations'] } }).get(
		'/health/ready',
		async ({ status }) => {
			let applied: unknown
			try {
				const rows = await db.execute<{ hash: string }>(
					sql`select hash from drizzle.__drizzle_migrations order by created_at desc limit 1`
				)
				applied = rows[0]?.hash
			} catch {
				return status(503, { ready: false, reason: 'The database is unavailable' })
			}
			if (applied !== newestMigration) return status(503, { ready: false, reason: 'The database needs migrating' })
			return { ready: true }
		},
		{
			response: { 200: Readiness, 503: Readiness },
			detail: {
				summary: 'Readiness',
				description: 'For load balancers and operators: 200 only when the database is reachable and fully migrated.'
			}
		}
	)
}
