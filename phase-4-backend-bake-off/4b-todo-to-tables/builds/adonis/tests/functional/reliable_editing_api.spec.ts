import Todo from '#models/todo'
import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 04, reliable editing, through the JSON API with two sessions (me
 * and Sam). Every test runs inside a transaction that is rolled back
 * afterwards.
 */

type TodoBody = { id: number; title: string; version: number }

async function twoPeople() {
  await makePerson('me@example.com')
  await makePerson('sam@example.com')
  const me = HttpSession.forTestServer()
  const sam = HttpSession.forTestServer()
  await me.signIn('me@example.com', PASSWORD)
  await sam.signIn('sam@example.com', PASSWORD)
  return { me, sam }
}

async function add(http: HttpSession, title: string) {
  const { data } = (await http.request('POST', '/api/todos', { title })) as { data: TodoBody }
  return data
}

test.group('Competing edits are caught', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("Someone saved first: my save is refused, I get Sam's title, and I can save mine anyway", async ({
    assert,
  }) => {
    const { me, sam } = await twoPeople()
    const opened = await add(me, 'Buy milk')

    await sam.request('PATCH', `/api/todos/${opened.id}`, {
      title: 'Buy oat milk',
      version: opened.version,
    })
    const mine = await me.send('PATCH', `/api/todos/${opened.id}`, {
      title: 'Buy soy milk',
      version: opened.version,
    })

    assert.equal(mine.status, 409)
    const conflict = mine.body as {
      errors: { message: string; code: string }[]
      current: TodoBody
    }
    assert.deepEqual(conflict.errors, [
      {
        message: 'Someone else changed this todo after you opened it. Nothing was saved.',
        code: 'E_EDIT_CONFLICT',
      },
    ])
    assert.deepEqual(
      { title: conflict.current.title, version: conflict.current.version },
      { title: 'Buy oat milk', version: opened.version + 1 }
    )
    assert.equal(await Todo.findOrFail(opened.id).then((result) => result.title), 'Buy oat milk')

    const anyway = await me.send('PATCH', `/api/todos/${opened.id}`, {
      title: 'Buy soy milk',
      version: conflict.current.version,
    })

    assert.equal(anyway.status, 200)
    assert.equal(await Todo.findOrFail(opened.id).then((result) => result.title), 'Buy soy milk')
  })

  test('Someone saved first: of two saves from the same version at the same moment, exactly one wins', async ({
    assert,
  }) => {
    const { me, sam } = await twoPeople()
    const opened = await add(me, 'Buy milk')

    const results = await Promise.all([
      me.send('PATCH', `/api/todos/${opened.id}`, { title: 'Mine', version: opened.version }),
      sam.send('PATCH', `/api/todos/${opened.id}`, { title: 'Theirs', version: opened.version }),
    ])

    assert.sameMembers(
      results.map((result) => result.status),
      [200, 409]
    )
    const winner = results.find((result) => result.status === 200)!.body as { data: TodoBody }
    assert.equal(await Todo.findOrFail(opened.id).then((result) => result.title), winner.data.title)
  })

  test("Someone deleted it: I'm told it no longer exists, and it isn't recreated", async ({
    assert,
  }) => {
    const { me, sam } = await twoPeople()
    const opened = await add(me, 'Buy milk')
    await sam.request('DELETE', `/api/todos/${opened.id}`)

    const mine = await me.send('PATCH', `/api/todos/${opened.id}`, {
      title: 'Buy soy milk',
      version: opened.version,
    })

    assert.deepEqual(mine, {
      status: 404,
      body: { errors: [{ message: 'Row not found', code: 'E_ROW_NOT_FOUND' }] },
    })
    assert.lengthOf(await Todo.all(), 0)
  })

  test('a change sent without a version is saved as before', async ({ assert }) => {
    const { me, sam } = await twoPeople()
    const opened = await add(me, 'Buy milk')
    await sam.request('PATCH', `/api/todos/${opened.id}`, { title: 'Buy oat milk' })

    const done = await me.send('PATCH', `/api/todos/${opened.id}`, { done: true })

    assert.equal(done.status, 200)
    assert.deepEqual(
      (done.body as { data: { title: string; done: boolean; version: number } }).data,
      { ...(done.body as { data: object }).data, title: 'Buy oat milk', done: true, version: 3 }
    )
  })
})

test.group('No duplicates from lost replies', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('The reply is lost: retrying the add with the same key leaves exactly one "Buy milk"', async ({
    assert,
  }) => {
    const { me } = await twoPeople()
    const key = randomUUID()

    const first = await me.send(
      'POST',
      '/api/todos',
      { title: 'Buy milk' },
      { 'idempotency-key': key }
    )
    // The reply to the first add never arrived; the client retries it.
    const retry = await me.send(
      'POST',
      '/api/todos',
      { title: 'Buy milk' },
      { 'idempotency-key': key }
    )

    assert.deepEqual([first.status, retry.status], [201, 200])
    assert.deepEqual(
      (retry.body as { data: TodoBody }).data,
      (first.body as { data: TodoBody }).data
    )
    assert.deepEqual(await me.titles(), ['Buy milk'])
  })

  test('The reply is lost: an add and its retry arriving at the same moment still add one', async ({
    assert,
  }) => {
    const { me } = await twoPeople()
    const key = randomUUID()

    const results = await Promise.all([
      me.send('POST', '/api/todos', { title: 'Buy milk' }, { 'idempotency-key': key }),
      me.send('POST', '/api/todos', { title: 'Buy milk' }, { 'idempotency-key': key }),
    ])

    assert.sameMembers(
      results.map((result) => result.status),
      [200, 201]
    )
    assert.deepEqual(await me.titles(), ['Buy milk'])
  })

  test('adds with different keys are different todos', async ({ assert }) => {
    const { me } = await twoPeople()

    await me.request('POST', '/api/todos', { title: 'Buy milk' })
    await me.send('POST', '/api/todos', { title: 'Buy milk' }, { 'idempotency-key': randomUUID() })

    assert.deepEqual(await me.titles(), ['Buy milk', 'Buy milk'])
  })

  test('an Idempotency-Key that is not a UUID is refused', async ({ assert }) => {
    const { me } = await twoPeople()

    const added = await me.send(
      'POST',
      '/api/todos',
      { title: 'Buy milk' },
      { 'idempotency-key': 'abc' }
    )

    assert.deepEqual(added, {
      status: 422,
      body: {
        errors: [
          {
            field: 'idempotencyKey',
            message: 'The Idempotency-Key header must be a UUID',
            rule: 'uuid',
          },
        ],
      },
    })
    assert.lengthOf(await Todo.all(), 0)
  })
})
