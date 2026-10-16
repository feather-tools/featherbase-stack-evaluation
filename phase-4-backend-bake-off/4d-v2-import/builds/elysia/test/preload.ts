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

// Dropping must never fail a run whose tests passed (F30). `with (force)` would have to terminate
// every backend in the database, and this login may not terminate another role's (an autovacuum
// worker after a large import), so: close our pools, end only our own leftover backends (a killed
// child server's), then a plain drop, which stops autovacuum itself. Retried briefly; if the
// database is still busy it is left for the next run's clean-up above, with a warning.
afterAll(async () => {
  await closeHarness()
  const c = new Client({ connectionString: base.toString() })
  await c.connect()
  try {
    for (let attempt = 1; ; attempt++) {
      await c.query(`select pg_terminate_backend(pid) from pg_stat_activity
        where datname = $1 and usename = current_user and pid <> pg_backend_pid()`, [name])
      try {
        await c.query(`drop database if exists "${name}"`)
        return
      } catch (e) {
        if (attempt >= 20) {
          console.warn(`[preload] left ${name} for the next run to drop: ${(e as Error).message}`)
          return
        }
        await Bun.sleep(250)
      }
    }
  } finally {
    await c.end()
  }
})
