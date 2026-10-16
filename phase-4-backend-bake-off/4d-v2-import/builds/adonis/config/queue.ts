import env from '#start/env'
import { defineConfig, drivers } from '@adonisjs/queue'

export default defineConfig({
  default: env.get('QUEUE_DRIVER', 'database'),

  adapters: {
    /** The same Postgres as the app: no Redis needed (FRAMEWORK-USAGE.md). */
    database: drivers.database({ connectionName: 'pg' }),
    sync: drivers.sync(),
  },

  worker: {
    concurrency: 2,
    idleDelay: '500ms',
    /**
     * Set explicitly (design.md §4): a job without a heartbeat for 30 s is
     * stalled; it is recovered once, and the import notices the second
     * delivery and marks itself Interrupted.
     */
    stalledThreshold: '30s',
    stalledInterval: '15s',
    maxStalledCount: 1,
    gracefulShutdown: true,
  },

  locations: ['./app/jobs/**/*.{ts,js}'],
})
