import env from '#start/env'
import { defineConfig } from '@adonisjs/lucid'

const dbConfig = defineConfig({
  connection: 'pg',

  connections: {
    /**
     * PostgreSQL 17. The app's own tables live in "public"; tables people
     * create live in the "data" schema (see design.md §9).
     */
    pg: {
      client: 'pg',
      connection: {
        host: env.get('DB_HOST'),
        port: env.get('DB_PORT'),
        user: env.get('DB_USER'),
        password: env.get('DB_PASSWORD'),
        database: env.get('DB_DATABASE'),
        // A transaction left open by a frozen worker (or any stuck request) ends
        // after a minute, releasing its locks (H8). Import batches never pause that long.
        idle_in_transaction_session_timeout: env.get('DB_IDLE_TX_TIMEOUT_MS') ?? 60_000,
        // knex's connection type doesn't list this node-postgres option; pg passes it on.
      } as Record<string, unknown>,
      migrations: {
        naturalSort: true,
        paths: ['database/migrations'],
      },
      schemaGeneration: {
        enabled: true,
        rulesPaths: ['./database/schema_rules.js'],
      },
      debug: false,
    },
  },
})

export default dbConfig
