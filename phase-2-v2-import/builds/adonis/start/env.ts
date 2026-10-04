/*
|--------------------------------------------------------------------------
| Environment variables service
|--------------------------------------------------------------------------
|
| The `Env.create` method creates an instance of the Env service. The
| service validates the environment variables and also cast values
| to JavaScript data types.
|
*/

import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  // Session
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory', 'database'] as const),

  /*
  |----------------------------------------------------------
  | Variables for configuring the drive package
  |----------------------------------------------------------
  */
  DRIVE_DISK: Env.schema.enum(['fs'] as const),
  /** The fs disk's folder; defaults to storage/. Test runs set their own. */
  DRIVE_ROOT: Env.schema.string.optional(),
  /** How long a transaction may sit idle before Postgres ends it (H8); 60 s by default. */
  DB_IDLE_TX_TIMEOUT_MS: Env.schema.number.optional(),
  /** How long a fix, undo or column change waits for an import holding the table; 5 s by default. */
  TABLE_LOCK_TIMEOUT_MS: Env.schema.number.optional(),
  /** How often a running import's worker says it is alive; 5 s by default. */
  IMPORT_HEARTBEAT_MS: Env.schema.number.optional(),

  /*
  |----------------------------------------------------------
  | Variables for configuring @adonisjs/queue
  |----------------------------------------------------------
  */
  QUEUE_DRIVER: Env.schema.enum(['database', 'sync'] as const),

  // Database
  DB_HOST: Env.schema.string({ format: 'host' }),
  DB_PORT: Env.schema.number(),
  DB_USER: Env.schema.string(),
  DB_PASSWORD: Env.schema.string.optional(),
  DB_DATABASE: Env.schema.string(),
  // Throwaway test databases are named <TEST_DB_PREFIX><random>
  TEST_DB_PREFIX: Env.schema.string.optional(),
})
