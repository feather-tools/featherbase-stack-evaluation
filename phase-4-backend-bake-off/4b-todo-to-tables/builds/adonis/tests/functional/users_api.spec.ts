import User from '#models/user'
import Todo from '#models/todo'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 02 (Users), through the JSON API with an ordinary HTTP client that
 * keeps cookies, against the app this test process serves (so every test
 * runs inside a transaction that is rolled back afterwards).
 */

async function accounts() {
  const users = await User.query().orderBy('id')
  return users.map((user) => user.email)
}

test.group('Sign up', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Create an account: I am signed in and see the list', async ({ assert }) => {
    const http = HttpSession.forTestServer()

    const signedUp = await http.send('POST', '/api/signup', {
      email: 'sam@example.com',
      password: PASSWORD,
    })

    assert.equal(signedUp.status, 201)
    const user = await User.findByOrFail('email', 'sam@example.com')
    assert.deepEqual(signedUp.body, { data: { id: user.id, email: 'sam@example.com' } })
    assert.deepEqual(await http.send('GET', '/api/todos'), {
      status: 200,
      body: { data: [], meta: { counts: { all: 0, open: 0, done: 0 } } },
    })
  })

  test("Email already used: no second account is created, and I'm told the email is taken", async ({
    assert,
  }) => {
    await makePerson('sam@example.com')
    const http = HttpSession.forTestServer()

    const again = await http.send('POST', '/api/signup', {
      email: 'sam@example.com',
      password: 'another password',
    })

    assert.equal(again.status, 422)
    assert.deepEqual(again.body, {
      errors: [{ field: 'email', message: 'That email is already taken', rule: 'database.unique' }],
    })
    assert.deepEqual(await accounts(), ['sam@example.com'])
    assert.equal(await http.listStatus(), 401)
  })

  test('Email already used: the same email in other letter case is the same account', async ({
    assert,
  }) => {
    await makePerson('sam@example.com')
    const http = HttpSession.forTestServer()

    const again = await http.send('POST', '/api/signup', {
      email: ' Sam@Example.COM ',
      password: 'another password',
    })

    assert.equal(again.status, 422)
    assert.deepEqual(again.body, {
      errors: [{ field: 'email', message: 'That email is already taken', rule: 'database.unique' }],
    })
    assert.deepEqual(await accounts(), ['sam@example.com'])
  })

  test('rejects an invalid email and a password shorter than 8 characters', async ({ assert }) => {
    const http = HttpSession.forTestServer()

    const response = await http.send('POST', '/api/signup', { email: 'sam', password: 'short' })

    assert.equal(response.status, 422)
    assert.deepEqual(response.body, {
      errors: [
        { field: 'email', message: 'Enter a valid email address', rule: 'email' },
        {
          field: 'password',
          message: 'Use at least 8 characters',
          rule: 'minLength',
          meta: { min: 8 },
        },
      ],
    })
    assert.deepEqual(await accounts(), [])
  })
})

test.group('Sign in and out', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Sign in: with the right password I see the list', async ({ assert }) => {
    const sam = await makePerson('sam@example.com')
    await Todo.create({ title: 'Buy milk', done: false })
    const http = HttpSession.forTestServer()

    const signedIn = await http.send('POST', '/api/session', {
      email: 'sam@example.com',
      password: PASSWORD,
    })

    assert.deepEqual(signedIn, { status: 200, body: { data: { id: sam.id, email: sam.email } } })
    assert.deepEqual(await http.titles(), ['Buy milk'])
  })

  test('Wrong password: I stay signed out and am told the email or password is wrong', async ({
    assert,
  }) => {
    await makePerson('sam@example.com')
    const http = HttpSession.forTestServer()

    const wrong = await http.send('POST', '/api/session', {
      email: 'sam@example.com',
      password: 'not my password',
    })

    assert.deepEqual(wrong, {
      status: 400,
      body: {
        errors: [{ message: 'The email or password is wrong', code: 'E_INVALID_CREDENTIALS' }],
      },
    })
    assert.equal(await http.listStatus(), 401)
  })

  test('Wrong password: an email with no account gets the same answer', async ({ assert }) => {
    const http = HttpSession.forTestServer()

    const unknown = await http.send('POST', '/api/session', {
      email: 'nobody@example.com',
      password: PASSWORD,
    })

    assert.deepEqual(unknown, {
      status: 400,
      body: {
        errors: [{ message: 'The email or password is wrong', code: 'E_INVALID_CREDENTIALS' }],
      },
    })
  })

  test('Sign in and out: after signing out the list is refused', async ({ assert }) => {
    await makePerson('sam@example.com')
    const http = HttpSession.forTestServer()
    await http.signIn('sam@example.com', PASSWORD)

    const signedOut = await http.send('DELETE', '/api/session')

    assert.equal(signedOut.status, 204)
    assert.equal(await http.listStatus(), 401)
  })
})

test.group("Errors don't reveal internals when signing in", (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('signing in with a NUL character in the email is a client error', async ({ assert }) => {
    const http = HttpSession.forTestServer()

    const response = await http.send('POST', '/api/session', {
      email: 'sam\u0000@example.com',
      password: PASSWORD,
    })

    assert.deepEqual(response, {
      status: 422,
      body: { errors: [{ field: 'email', message: 'Enter a valid email address', rule: 'email' }] },
    })
  })
})

test.group('Signed-in use only', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('API without signing in: listing todos is refused, and no todos are returned', async ({
    assert,
  }) => {
    await Todo.create({ title: 'Buy milk', done: false })
    const http = HttpSession.forTestServer()

    const listed = await http.send('GET', '/api/todos')

    assert.deepEqual(listed, {
      status: 401,
      body: { errors: [{ message: 'Sign in first', code: 'E_UNAUTHORIZED_ACCESS' }] },
    })
  })

  test('Not signed in: adding, changing and deleting todos are refused, and nothing changes', async ({
    assert,
  }) => {
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    const http = HttpSession.forTestServer()

    const added = await http.send('POST', '/api/todos', { title: 'Walk the dog' })
    const changed = await http.send('PATCH', `/api/todos/${todo.id}`, { title: 'Buy bread' })
    const deleted = await http.send('DELETE', `/api/todos/${todo.id}`)

    assert.deepEqual([added.status, changed.status, deleted.status], [401, 401, 401])
    const rows = await db.from('todos').select('title')
    assert.deepEqual(rows, [{ title: 'Buy milk' }])
  })
})

test.group('Show who did what', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Someone else changes my todo: it shows me as creator and them as last changed by', async ({
    assert,
  }) => {
    const me = await makePerson('me@example.com')
    const sam = await makePerson('sam@example.com')
    const mine = HttpSession.forTestServer()
    const theirs = HttpSession.forTestServer()
    await mine.signIn('me@example.com', PASSWORD)
    await theirs.signIn('sam@example.com', PASSWORD)

    const added = (await mine.request('POST', '/api/todos', { title: 'Buy milk' })) as {
      data: { id: number; createdBy: unknown; lastChangedBy: unknown }
    }
    assert.deepEqual(added.data.createdBy, { id: me.id, email: 'me@example.com' })
    assert.deepEqual(added.data.lastChangedBy, { id: me.id, email: 'me@example.com' })

    await theirs.request('PATCH', `/api/todos/${added.data.id}`, { title: 'Buy oat milk' })

    const [todo] = (await mine.list()) as unknown as {
      title: string
      createdBy: unknown
      lastChangedBy: unknown
    }[]
    assert.deepEqual(
      { title: todo.title, createdBy: todo.createdBy, lastChangedBy: todo.lastChangedBy },
      {
        title: 'Buy oat milk',
        createdBy: { id: me.id, email: 'me@example.com' },
        lastChangedBy: { id: sam.id, email: 'sam@example.com' },
      }
    )
  })

  test('Someone else changes my todo: marking it done also counts as a change', async ({
    assert,
  }) => {
    const me = await makePerson('me@example.com')
    const sam = await makePerson('sam@example.com')
    const todo = await Todo.create({
      title: 'Buy milk',
      done: false,
      createdById: me.id,
      lastChangedById: me.id,
    })
    const theirs = HttpSession.forTestServer()
    await theirs.signIn('sam@example.com', PASSWORD)

    const changed = (await theirs.request('PATCH', `/api/todos/${todo.id}`, { done: true })) as {
      data: { done: boolean; createdBy: unknown; lastChangedBy: unknown }
    }

    assert.deepEqual(
      {
        done: changed.data.done,
        createdBy: changed.data.createdBy,
        lastChangedBy: changed.data.lastChangedBy,
      },
      {
        done: true,
        createdBy: { id: me.id, email: 'me@example.com' },
        lastChangedBy: { id: sam.id, email: 'sam@example.com' },
      }
    )
  })

  test('Todos from before accounts: it keeps its title and done state and shows no creator', async ({
    assert,
  }) => {
    await db.table('todos').insert({
      title: 'Buy milk',
      done: true,
      created_at: new Date(),
      updated_at: new Date(),
    })
    await makePerson('me@example.com')
    const http = HttpSession.forTestServer()
    await http.signIn('me@example.com', PASSWORD)

    const [todo] = (await http.list()) as unknown as Record<string, unknown>[]

    assert.deepEqual(
      {
        title: todo.title,
        done: todo.done,
        createdBy: todo.createdBy,
        lastChangedBy: todo.lastChangedBy,
      },
      { title: 'Buy milk', done: true, createdBy: null, lastChangedBy: null }
    )
  })
})

test.group('Passwords are never exposed', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Look for my password: it appears in none of the responses, and is not stored as typed', async ({
    assert,
  }) => {
    const password = 'MySecret-Pa55word'
    const http = HttpSession.forTestServer()

    await http.send('POST', '/api/signup', { email: 'sam@example.com', password: 'short' })
    await http.signUp('sam@example.com', password)
    await http.send('POST', '/api/signup', { email: 'sam@example.com', password })
    const added = (await http.request('POST', '/api/todos', { title: 'Buy milk' })) as {
      data: { id: number }
    }
    await http.request('PATCH', `/api/todos/${added.data.id}`, { done: true })
    await http.list()
    await http.send('GET', '/')
    await http.send('GET', '/', undefined, { 'x-inertia': 'true', 'accept': 'text/html' })
    await http.request('DELETE', '/api/session')
    await http.send('POST', '/api/session', { email: 'sam@example.com', password: 'wrong one' })
    await http.signIn('sam@example.com', password)
    await http.send('GET', '/login')

    assert.isAtLeast(http.responses.length, 12)
    for (const response of http.responses) {
      assert.notInclude(response.text, password, `${response.method} ${response.path} body`)
      assert.notInclude(response.headers, password, `${response.method} ${response.path} headers`)
    }

    const [stored] = await db.from('users').select('password')
    assert.notEqual(stored.password, password)
    assert.notInclude(stored.password, password)
  })
})
