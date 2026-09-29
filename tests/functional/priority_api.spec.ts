import Todo from '#models/todo'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 03, priority, through the JSON API. Every test runs inside a
 * transaction that is rolled back afterwards.
 */

type TodoBody = { id: number; title: string; done: boolean; priority: string }

async function signedIn() {
  await makePerson('me@example.com')
  const http = HttpSession.forTestServer()
  await http.signIn('me@example.com', PASSWORD)
  return http
}

async function add(http: HttpSession, body: Record<string, unknown>) {
  const { data } = (await http.request('POST', '/api/todos', body)) as { data: TodoBody }
  return data
}

async function listed(http: HttpSession) {
  const todos = (await http.list()) as unknown as TodoBody[]
  return todos.map(({ title, done, priority }) => ({ title, done, priority }))
}

test.group('Set a priority', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Make it urgent: "Buy milk" shows as high, keeping its title, done state and place in the list', async ({
    assert,
  }) => {
    const http = await signedIn()
    const milk = await add(http, { title: 'Buy milk' })
    await add(http, { title: 'Walk the dog' })
    await http.request('PATCH', `/api/todos/${milk.id}`, { done: true })

    const changed = (await http.request('PATCH', `/api/todos/${milk.id}`, {
      priority: 'high',
    })) as { data: TodoBody }

    assert.equal(changed.data.priority, 'high')
    assert.deepEqual(await listed(http), [
      { title: 'Walk the dog', done: false, priority: 'normal' },
      { title: 'Buy milk', done: true, priority: 'high' },
    ])
  })

  test('Add without choosing: "Call Sam" is normal', async ({ assert }) => {
    const http = await signedIn()

    const todo = await add(http, { title: 'Call Sam' })

    assert.equal(todo.priority, 'normal')
    assert.deepEqual(await listed(http), [{ title: 'Call Sam', done: false, priority: 'normal' }])
  })

  test('adding with a priority keeps it', async ({ assert }) => {
    const http = await signedIn()

    const todo = await add(http, { title: 'Pay rent', priority: 'low' })

    assert.equal(todo.priority, 'low')
  })
})

test.group('The contract is enforced both ways: requests', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('A bad priority: "urgent" is not allowed, and nothing changes', async ({ assert }) => {
    const http = await signedIn()
    const milk = await add(http, { title: 'Buy milk', priority: 'low' })

    const changed = await http.send('PATCH', `/api/todos/${milk.id}`, {
      title: 'Buy oat milk',
      priority: 'urgent',
    })

    assert.deepEqual(changed, {
      status: 422,
      body: {
        errors: [
          {
            field: 'priority',
            message: 'Priority must be low, normal or high',
            rule: 'enum',
            meta: { choices: ['low', 'normal', 'high'] },
          },
        ],
      },
    })
    assert.deepEqual(await listed(http), [{ title: 'Buy milk', done: false, priority: 'low' }])
  })

  test('A bad priority: adding with "urgent" saves nothing', async ({ assert }) => {
    const http = await signedIn()

    const added = await http.send('POST', '/api/todos', { title: 'Buy milk', priority: 'urgent' })

    assert.equal(added.status, 422)
    assert.lengthOf(await Todo.all(), 0)
  })

  test('A bad priority: sending no value (null) is not allowed, and nothing changes', async ({
    assert,
  }) => {
    const http = await signedIn()
    const milk = await add(http, { title: 'Buy milk', priority: 'high' })

    const changed = await http.send('PATCH', `/api/todos/${milk.id}`, { priority: null })

    assert.deepEqual(changed, {
      status: 422,
      body: {
        errors: [
          { field: 'priority', message: 'Priority must be low, normal or high', rule: 'required' },
        ],
      },
    })
    assert.deepEqual(await listed(http), [{ title: 'Buy milk', done: false, priority: 'high' }])
  })

  test('a request body that is a JSON array, not an object, is refused and saves nothing', async ({
    assert,
  }) => {
    const http = await signedIn()

    const added = await http.send('POST', '/api/todos', [{ title: 'Buy milk' }])

    assert.deepEqual(added, {
      status: 400,
      body: { errors: [{ message: 'The request body must be a JSON object' }] },
    })
    assert.lengthOf(await Todo.all(), 0)
  })
})
