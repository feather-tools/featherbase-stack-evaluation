import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { freePort } from '#tests/support/free_port'
import { ServerProcess } from '#tests/support/server_process'
import { UpgradeDatabase } from '#tests/support/upgrade_database'

/**
 * Change 04: the database becomes unavailable while the app runs, then
 * comes back. The app runs as its own process on a throwaway database of
 * its own; "stopping" that database means refusing new connections to it
 * and ending the open ones (PostgreSQL itself is shared on this machine, so
 * it isn't shut down), and "starting" it means allowing connections again.
 */

const PASSWORD = 'correct horse battery'

async function stopDatabase(name: string) {
  await db.rawQuery(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS false`)
  await db.rawQuery(
    'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = ? AND pid <> pg_backend_pid()',
    [name]
  )
}

async function startDatabase(name: string) {
  await db.rawQuery(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS true`)
}

async function readiness(server: ServerProcess) {
  const response = await fetch(`${server.url}/health/ready`)
  const body = (await response.json()) as {
    ready: boolean
    checks: { name: string; status: string }[]
  }
  return { status: response.status, ready: body.ready }
}

test.group('An unavailable database is never hidden', (group) => {
  let database: UpgradeDatabase
  let server: ServerProcess

  group.each.setup(async () => {
    database = await UpgradeDatabase.create('outage')
    await database.migrate()
    server = new ServerProcess(await freePort(), { DATABASE_URL: database.url })
    await server.start()
    return async () => {
      await server.stop()
      await startDatabase(database.name)
      await database.destroy()
    }
  })

  test('The database goes away and returns: changes during the outage are refused with a message, then saving works again with nothing lost', async ({
    assert,
  }) => {
    await server.signUp('me@example.com', PASSWORD)
    await server.request('POST', '/api/todos', { title: 'Buy milk' })

    await stopDatabase(database.name)
    const duringOutage = await server.send('POST', '/api/todos', { title: 'Walk the dog' })

    assert.deepEqual(duringOutage, {
      status: 503,
      body: {
        errors: [
          {
            message: 'The database is unavailable, so nothing was saved. Try again in a moment.',
            code: 'E_DATABASE_UNAVAILABLE',
          },
        ],
      },
    })

    await startDatabase(database.name)
    const afterwards = await server.send('POST', '/api/todos', { title: 'Walk the dog' })

    assert.equal(afterwards.status, 201)
    assert.deepEqual(await server.titles(), ['Walk the dog', 'Buy milk'])
  }).timeout(120_000)

  test('Database down: the readiness check says not ready, and ready again once the database is back', async ({
    assert,
  }) => {
    const before = await readiness(server)

    await stopDatabase(database.name)
    const down = await readiness(server)
    await startDatabase(database.name)
    const back = await readiness(server)

    assert.deepEqual(
      [before, down, back],
      [
        { status: 200, ready: true },
        { status: 503, ready: false },
        { status: 200, ready: true },
      ]
    )
  }).timeout(120_000)

  test('Readiness reflects the database: a database missing a migration is not ready', async ({
    assert,
  }) => {
    await database.rollBackTo('1790674077406_add_projects_and_versions')

    assert.deepEqual(await readiness(server), { status: 503, ready: false })

    await database.migrate()
    assert.deepEqual(await readiness(server), { status: 200, ready: true })
  }).timeout(120_000)
})
