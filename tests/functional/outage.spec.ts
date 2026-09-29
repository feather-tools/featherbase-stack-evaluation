import { test } from '@japa/runner'
import { freePort } from '#tests/support/free_port'
import { startDatabase, stopDatabase } from '#tests/support/outage'
import { ServerProcess } from '#tests/support/server_process'
import { UpgradeDatabase } from '#tests/support/upgrade_database'

/**
 * Change 04: the database becomes unavailable while the app runs, then
 * comes back. The app runs as its own process on a throwaway database of
 * its own, which `stopDatabase` / `startDatabase` make unavailable and
 * available again. The page shown meanwhile is tested in
 * tests/browser/outage.spec.ts.
 */

const PASSWORD = 'correct horse battery'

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

test.group('An unavailable database is never hidden: a database that does not exist', (group) => {
  let database: UpgradeDatabase
  let server: ServerProcess

  group.each.setup(async () => {
    database = await UpgradeDatabase.create('missing')
    await database.migrate()
    /**
     * Cookie sessions survive the restart below (tests otherwise keep
     * sessions in memory); DEV_MODE serves the page's browser code.
     */
    server = new ServerProcess(await freePort(), {
      DATABASE_URL: database.url,
      DEV_MODE: 'true',
      SESSION_DRIVER: 'cookie',
    })
    await server.start()
    return async () => {
      await server.stop()
      await database.destroy()
    }
  })

  test('The app points at a database that does not exist: pages say the database is unavailable (503) and saves are refused with the same message', async ({
    assert,
  }) => {
    await server.signUp('me@example.com', PASSWORD)
    await server.stop()
    const missing = new URL(database.url)
    missing.pathname = `${missing.pathname}_does_not_exist`
    server.env.DATABASE_URL = missing.href
    await server.start()

    const page = await server.send('GET', '/?filter=open', undefined, { accept: 'text/html' })
    const save = await server.send('POST', '/api/todos', { title: 'Walk the dog' })

    assert.equal(page.status, 503)
    const data = String(page.body).match(
      /<script data-page="app" type="application\/json">(.*?)<\/script>/s
    )
    const inertiaPage = JSON.parse(data?.[1] ?? '{}')
    assert.deepEqual(
      { component: inertiaPage.component, retryUrl: inertiaPage.props?.retryUrl },
      { component: 'errors/database_unavailable', retryUrl: '/?filter=open' }
    )
    assert.deepEqual(save, {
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
  }).timeout(120_000)
})
