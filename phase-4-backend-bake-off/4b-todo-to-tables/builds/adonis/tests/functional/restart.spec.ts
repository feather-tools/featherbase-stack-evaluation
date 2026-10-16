import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { createServer } from 'node:net'
import { freePort } from '#tests/support/free_port'
import { ServerProcess, type TodoJson } from '#tests/support/server_process'

/**
 * Running the real app as a separate process: "Keep my todos" (basic-todos),
 * plus two checks of how the app runs (stopping cleanly, taking its database
 * from the environment) that ENGINEERING.md leaves to review.
 *
 * The server runs against the run's throwaway database, so its writes are
 * real commits (a separate process can't see the other tests' rolled-back
 * transactions). The tables are emptied afterwards.
 *
 * Since change 02 the list needs a signed-in session. Tests run with the
 * memory session store, so a restart ends the session and the client signs
 * in again, as a person would.
 */

const EMAIL = 'me@example.com'
const PASSWORD = 'correct horse battery'

/**
 * Whether nothing is listening on the port any more.
 */
function portIsFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, 'localhost', () => probe.close(() => resolve(true)))
  })
}

test.group('Running the app as its own process', (group) => {
  let server: ServerProcess

  group.each.setup(async () => {
    server = new ServerProcess(await freePort())
    return async () => {
      await server.stop()
      await db.from('todos').delete()
      await db.from('users').delete()
    }
  })

  test('Come back later: after a restart my list is exactly as I left it', async ({ assert }) => {
    await server.start()
    await server.signUp(EMAIL, PASSWORD)

    const add = async (title: string) =>
      ((await server.request('POST', '/api/todos', { title })) as { data: TodoJson }).data
    const milk = await add('Buy milk')
    const dog = await add('Walk the dog')
    const mum = await add('Call mum')
    await server.request('PATCH', `/api/todos/${milk.id}`, { done: true })
    await server.request('PATCH', `/api/todos/${dog.id}`, { title: 'Walk the cat' })
    await server.request('DELETE', `/api/todos/${mum.id}`)
    const before = await server.list()

    await server.stop()
    await assert.rejects(() => fetch(`${server.url}/api/todos`))
    await server.start()
    server.forget()
    await server.signIn(EMAIL, PASSWORD)

    const after = await server.list()
    assert.deepEqual(after, before)
    assert.deepEqual(
      after.map(({ title, done }) => ({ title, done })),
      [
        { title: 'Walk the cat', done: false },
        { title: 'Buy milk', done: true },
      ]
    )
  }).timeout(60_000)

  test('stops within seconds, frees its port and starts on it again', async ({ assert }) => {
    await server.start()

    const stoppedIn = await server.stop()

    assert.isBelow(stoppedIn, 5000)
    assert.isTrue(await portIsFree(server.port))
    await server.start()
    await server.signUp(EMAIL, PASSWORD)
    assert.deepEqual(await server.list(), [])
  }).timeout(60_000)

  test('uses the database given in DATABASE_URL', async ({ assert }) => {
    /**
     * .env points at the development database; this run's DATABASE_URL
     * (inherited by the app process) points at its throwaway database. A row
     * written straight into the throwaway database must show up in the app.
     */
    assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/todo_adonis_t_/)
    await db.table('todos').insert({
      title: 'Written straight to the test database',
      done: false,
      created_at: new Date(),
      updated_at: new Date(),
    })

    await server.start()
    await server.signUp(EMAIL, PASSWORD)

    const todos = await server.list()
    const titles = todos.map((todo) => todo.title)
    assert.deepEqual(titles, ['Written straight to the test database'])
  }).timeout(60_000)
})
