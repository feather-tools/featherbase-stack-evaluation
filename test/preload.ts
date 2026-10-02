// Runs once before every test file: one throwaway database per `bun test` run,
// migrated, and dropped when the run ends. Never touches the real database.
import { afterAll } from 'bun:test'
import { Client } from 'pg'
import { runMigrations } from '../src/server/db/migrate'
import { closeHarness } from './harness'

const prefix = Bun.env.TEST_DB_PREFIX || 'fb2_elysia_t_'
if (!prefix.startsWith('fb2_elysia_t_')) throw new Error('Test databases must use the fb2_elysia_t_ prefix')

const base = new URL(Bun.env.DATABASE_URL!)
const name = `${prefix}${process.pid}_${Date.now().toString(36)}`
const admin = new Client({ connectionString: base.toString() })
await admin.connect()
// A run that was killed leaves its database behind: drop ours whose process is certainly gone.
// Only ESRCH means gone; EPERM is someone else's live process (another session's run), so keep it.
const gone = (pid: number) => { try { process.kill(pid, 0); return false } catch (e) { return (e as { code?: string }).code === 'ESRCH' } }
for (const { datname } of (await admin.query<{ datname: string }>(`select datname from pg_database where datname like '${prefix}%'`)).rows) {
  const match = datname.slice(prefix.length).match(/^(\d+)_[a-z0-9]+$/)
  if (!match || !gone(Number(match[1]))) continue
  try {
    await admin.query(`drop database if exists "${datname}"`) // no force: a database still in use is left alone
  } catch {
    // in use or not ours to drop: leave it
  }
}
await admin.query(`create database "${name}"`)
await admin.end()

const url = new URL(base)
url.pathname = `/${name}`
Bun.env.TEST_DATABASE_URL = url.toString()
await runMigrations(url.toString())

afterAll(async () => {
  await closeHarness()
  const c = new Client({ connectionString: base.toString() })
  await c.connect()
  await c.query(`drop database if exists "${name}" with (force)`)
  await c.end()
})
