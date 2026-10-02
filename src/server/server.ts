// The composition root: database, auth, queue, workers and the app. Used by index.ts and tests.
import { PgBoss } from 'pg-boss'
import { createAuth } from './auth/auth'
import { createDb } from './db/client'
import { createApp } from './http/app'
import { setUpQueues, startWorkers, type ImportFaults } from './imports'

export type ServerOptions = {
  databaseUrl: string
  authSecret: string
  baseURL?: string
  trustedOrigins?: string[]
  faults?: ImportFaults
}

export async function createServer(opts: ServerOptions) {
  const { db, pool } = createDb(opts.databaseUrl)
  const auth = createAuth(db, { secret: opts.authSecret, baseURL: opts.baseURL, trustedOrigins: opts.trustedOrigins })
  const boss = new PgBoss({ connectionString: opts.databaseUrl, monitorIntervalSeconds: 10, useListenNotify: true })
  boss.on('error', (e) => console.error('[pg-boss]', e.message))
  await boss.start()
  await setUpQueues(boss)
  const faults: ImportFaults = opts.faults ?? {}
  const stopSweep = await startWorkers({ db, boss, faults })
  const app = createApp({ db, auth, boss, faults })
  return {
    app, db, auth, boss, faults,
    async stop(graceful = true, timeout = 30_000) {
      stopSweep()
      await boss.stop({ graceful, timeout })
      await pool.end()
    },
  }
}

export type Server = Awaited<ReturnType<typeof createServer>>
