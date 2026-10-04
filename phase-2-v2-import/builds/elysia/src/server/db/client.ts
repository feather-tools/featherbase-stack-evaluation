import { Pool } from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import * as schema from './schema'

export type Db = NodePgDatabase<typeof schema>
/** A Drizzle transaction or the database itself: anything we can run statements on. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type Executor = Db | Tx

export function createDb(url: string, max = 10): { db: Db; pool: Pool } {
  // Every session runs in UTC; values are converted at the edges (design.md §5).
  const pool = new Pool({ connectionString: url, max, options: '-c TimeZone=UTC' })
  return { db: drizzle(pool, { schema }), pool }
}
