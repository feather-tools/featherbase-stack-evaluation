// Spike: Drizzle (node-postgres) runtime DDL inside a transaction, value round trips,
// a runtime pgTable built from metadata, and pg-boss on Bun with a dead-letter queue.
import { Client, Pool } from 'pg'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql, eq } from 'drizzle-orm'
import { pgTable, bigint, numeric, timestamp, text, boolean, date, integer } from 'drizzle-orm/pg-core'
import { PgBoss } from 'pg-boss'

const base = new URL(process.env.DATABASE_URL!)
const dbName = `${process.env.TEST_DB_PREFIX ?? 'fb2_elysia_t_'}spike_${Date.now()}`
const admin = new Client({ connectionString: base.toString() })
await admin.connect()
await admin.query(`create database "${dbName}"`)
const url = new URL(base); url.pathname = '/' + dbName
const pool = new Pool({ connectionString: url.toString() })
const db = drizzle(pool)

try {
  // 1. DDL is transactional: a failure after CREATE TABLE leaves nothing.
  try {
    await db.transaction(async tx => {
      await tx.execute(sql`create table ${sql.identifier('t_1')} (id bigint generated always as identity primary key, ${sql.identifier('c_1')} text)`)
      await tx.execute(sql`insert into ${sql.identifier('t_1')} (${sql.identifier('c_1')}) values ('row')`)
      throw new Error('forced failure')
    })
  } catch (e) { console.log('tx threw:', (e as Error).message) }
  const r = await db.execute(sql`select to_regclass('t_1') as t`)
  console.log('t_1 after rollback:', r.rows[0].t)

  // 2. A runtime table built from metadata, with modes that keep values exact.
  await db.execute(sql`create table t_2 (id bigint generated always as identity primary key, _version integer not null default 1,
    c_1 numeric, c_2 timestamptz(3), c_3 date, c_4 boolean, c_5 text[], c_6 text)`)
  await db.execute(sql`create unique index t_2_c_6_norm on t_2 (lower(regexp_replace(c_6, '\\s', '', 'g')))`)
  const t2 = pgTable('t_2', {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    version: integer('_version').notNull().default(1),
    c_1: numeric('c_1'), c_2: timestamp('c_2', { withTimezone: true, precision: 3, mode: 'string' }),
    c_3: date('c_3', { mode: 'string' }), c_4: boolean('c_4'), c_5: text('c_5').array(), c_6: text('c_6'),
  })
  const [row] = await db.insert(t2).values({
    c_1: '1.23e-16', c_2: '2024-06-14T04:15:07.250Z', c_3: '2024-06-14', c_4: true, c_5: ['Red', 'Blue'], c_6: 'P-101',
  }).returning()
  console.log('round trip:', JSON.stringify(row))
  const big = await db.insert(t2).values({ c_1: '123456789012345678901234.5' }).returning({ c_1: t2.c_1 })
  console.log('long numeric:', big[0].c_1)
  try { await db.insert(t2).values({ c_6: ' p-101' }) } catch (e) { console.log('normalised unique index:', (e as any).cause?.code ?? (e as any).code) }

  // 3. Sequence values: a rolled-back insert consumes an id; a SELECT-only preview does not.
  const before = await db.execute(sql`select last_value from t_2_id_seq`)
  await db.select().from(t2).where(eq(t2.c_6, 'P-101'))
  const after = await db.execute(sql`select last_value from t_2_id_seq`)
  console.log('sequence before/after a read-only preview:', before.rows[0].last_value, after.rows[0].last_value)

  // 4. pg-boss on Bun: failing handler -> dead letter queue -> "interrupted" marker.
  const boss = new PgBoss({ connectionString: url.toString() })
  boss.on('error', e => console.log('boss error', e.message))
  await boss.start()
  await boss.createQueue('import-interrupted')
  await boss.createQueue('import-run', { retryLimit: 0, deadLetter: 'import-interrupted', heartbeatSeconds: 10, expireInSeconds: 3600 })
  const seen: string[] = []
  await boss.work('import-run', async ([job]) => { seen.push(`run ${JSON.stringify(job.data)}`); throw new Error('server failed after row 5000') })
  await boss.work('import-interrupted', async ([job]) => { seen.push(`dead letter ${JSON.stringify(job.data)}`) })
  // enqueue inside our own transaction
  const { fromDrizzle } = await import('pg-boss')
  await db.transaction(async tx => { await boss.send('import-run', { importId: 7 }, { db: fromDrizzle(tx, sql) }) })
  for (let i = 0; i < 40 && seen.length < 2; i++) await Bun.sleep(250)
  console.log('pg-boss events:', seen)
  await boss.stop({ graceful: false, wait: true })
} finally {
  await pool.end()
  await admin.query(`drop database "${dbName}" with (force)`)
  await admin.end()
  console.log('dropped', dbName.replace(/_\d+$/, '_<ts>'))
}
