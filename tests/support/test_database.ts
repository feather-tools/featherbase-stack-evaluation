/**
 * Throwaway test databases. The login and the name prefix come from .env
 * (TEST_DB_PREFIX); credentials are never printed.
 */
import { readFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { parseEnv } from 'node:util'
import pg from 'pg'

function settings(envFile: URL) {
  const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}
  const get = (key: string) => process.env[key] ?? fileEnv[key]
  const prefix = get('TEST_DB_PREFIX')
  if (!prefix) throw new Error('TEST_DB_PREFIX is not set in .env')
  return {
    prefix,
    connection: {
      host: get('DB_HOST'),
      port: Number(get('DB_PORT') ?? 5432),
      user: get('DB_USER'),
      password: get('DB_PASSWORD'),
      database: 'postgres',
    },
  }
}

async function withAdmin<T>(envFile: URL, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client(settings(envFile).connection)
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

export async function createThrowawayDatabase(envFile: URL) {
  const { prefix } = settings(envFile)
  const name = `${prefix}${randomBytes(4).toString('hex')}`
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error('Unexpected test database name')
  await withAdmin(envFile, (c) => c.query(`CREATE DATABASE ${name}`))
  // A test that dies with a transaction open would hold its locks, and the
  // teardown's migration rollback would wait on them for ever. Postgres ends
  // such a session after 20 s, so the run fails instead of hanging.
  await withAdmin(envFile, (c) =>
    c.query(`ALTER DATABASE ${name} SET idle_in_transaction_session_timeout = '20s'`)
  )
  const database = {
    name,
    dropped: false,
    drop: async () => {
      if (database.dropped) return
      database.dropped = true
      await withAdmin(envFile, (c) =>
        c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
      ).catch((error) => console.error(`Could not drop test database ${name}: ${error.message}`))
    },
  }
  return database
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, 'localhost', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}
