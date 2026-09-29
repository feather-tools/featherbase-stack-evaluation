import db from '@adonisjs/lucid/services/db'

/**
 * Making one database unavailable and available again (change 04), for an
 * app process that uses it. PostgreSQL is shared on this machine, so it
 * isn't shut down: "stopping" the database refuses new connections to it
 * and ends the open ones; "starting" it allows connections again.
 */
export async function stopDatabase(name: string) {
  await db.rawQuery(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS false`)
  await db.rawQuery(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ? AND pid <> pg_backend_pid()',
    [name]
  )
}

export async function startDatabase(name: string) {
  await db.rawQuery(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS true`)
}
