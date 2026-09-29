import pg from 'pg'
import { randomBytes } from 'node:crypto'
import { EnvLoader, EnvParser } from '@adonisjs/core/env'

/**
 * Every test run gets its own throwaway PostgreSQL database, named
 * "todo_adonis_t_<random>", created before the application boots and dropped
 * after the run. Lucid can migrate, truncate and roll back, but it cannot
 * create or drop a database, so this small helper does that part.
 *
 * The server credentials come from DATABASE_URL (process env first, then the
 * .env files, read with the AdonisJS env loader). Only the database name is
 * replaced; the database DATABASE_URL points to is never touched.
 */
export const TEST_DATABASE_PREFIX = 'todo_adonis_t_'

async function readBaseUrl(appRoot: URL) {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL
  }

  for (const { contents } of await new EnvLoader(appRoot).load()) {
    const values = await new EnvParser(contents, appRoot).parse()
    if (values.DATABASE_URL) {
      return String(values.DATABASE_URL)
    }
  }

  throw new Error('DATABASE_URL is not set: tests need a PostgreSQL server to create a database on')
}

function withDatabase(url: string, database: string) {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  return parsed.toString()
}

/**
 * Runs one statement on the server's maintenance database ("postgres").
 */
async function onServer(baseUrl: string, sql: string) {
  const client = new pg.Client({ connectionString: withDatabase(baseUrl, 'postgres') })
  await client.connect()
  try {
    await client.query(sql)
  } finally {
    await client.end()
  }
}

/**
 * Creates the database and points process.env.DATABASE_URL at it, so the
 * application (and any server process a test spawns) uses it. Returns a
 * function that drops it.
 */
export async function createTestDatabase(appRoot: URL) {
  const baseUrl = await readBaseUrl(appRoot)
  const name = `${TEST_DATABASE_PREFIX}${Date.now()}_${randomBytes(3).toString('hex')}`

  await onServer(baseUrl, `CREATE DATABASE "${name}"`)
  process.env.DATABASE_URL = withDatabase(baseUrl, name)

  return async function dropTestDatabase() {
    await onServer(baseUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  }
}

/**
 * DROP … WITH (FORCE) ends the database's connections first, but a
 * non-superuser can't end a background worker (such as autovacuum) that
 * happens to be in it; that passes within moments, so try again briefly.
 */
async function dropWithRetries(baseUrl: string, name: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await onServer(baseUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    } catch (error) {
      if (attempt >= 20) throw error
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
}

/**
 * Another throwaway database on the same server, for tests that need a
 * database of their own (e.g. upgrading a populated database). Returns its
 * URL and a function that drops it.
 */
export async function createExtraDatabase(label: string) {
  const baseUrl = process.env.DATABASE_URL
  if (!baseUrl) throw new Error('DATABASE_URL is not set')
  const name = `${TEST_DATABASE_PREFIX}${label}_${Date.now()}_${randomBytes(3).toString('hex')}`

  await onServer(baseUrl, `CREATE DATABASE "${name}"`)
  return {
    url: withDatabase(baseUrl, name),
    drop: () => dropWithRetries(baseUrl, name),
  }
}
