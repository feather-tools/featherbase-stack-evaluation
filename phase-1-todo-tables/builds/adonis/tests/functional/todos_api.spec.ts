import Todo from '#models/todo'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { ApiClient } from '@japa/api-client'
import testUtils from '@adonisjs/core/services/test_utils'
import type User from '#models/user'
import { makePerson } from '#tests/support/people'

/**
 * The todos JSON API, checked against the change 01 spec scenarios.
 * Every test runs inside a transaction that is rolled back afterwards, as a
 * signed-in person (change 02).
 */

let me: User

async function savedCount() {
  const counts = await Todo.counts()
  return counts.all
}

async function add(client: ApiClient, title: string) {
  const response = await client.post('/api/todos').loginAs(me).withCsrfToken().json({ title })
  response.assertStatus(201)
  return response.body().data as { id: number; title: string; done: boolean }
}

function change(client: ApiClient, id: number, changes: Record<string, unknown>) {
  return client.patch(`/api/todos/${id}`).loginAs(me).withCsrfToken().json(changes)
}

async function titles(client: ApiClient, filter = 'all') {
  const response = await client.get('/api/todos').loginAs(me).qs({ filter })
  response.assertStatus(200)
  return (response.body().data as { title: string }[]).map((todo) => todo.title)
}

test.group('Add a todo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Add: "Buy milk" appears at the top of my list', async ({ client, assert }) => {
    await add(client, 'Walk the dog')
    const todo = await add(client, 'Buy milk')

    assert.containSubset(todo, { title: 'Buy milk', done: false })
    assert.deepEqual(await titles(client), ['Buy milk', 'Walk the dog'])
  })

  test('Add a todo: spaces at either end of a title are removed', async ({ client, assert }) => {
    const todo = await add(client, '  Buy  milk  ')
    assert.equal(todo.title, 'Buy  milk')
  })

  test('Add a todo: tabs and line breaks at either end are removed too', async ({ client }) => {
    const response = await client
      .post('/api/todos')
      .loginAs(me)
      .withCsrfToken()
      .json({ title: '\t\n Buy  milk \r\n\t' })

    response.assertStatus(201)
    response.assertBodyContains({ data: { title: 'Buy  milk' } })
  })

  test('Blank title: a title of only tabs and line breaks saves nothing', async ({
    client,
    assert,
  }) => {
    const response = await client
      .post('/api/todos')
      .loginAs(me)
      .withCsrfToken()
      .json({ title: '\t\n \r\n' })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'title', message: "Title can't be blank" }] })
    assert.equal(await savedCount(), 0)
  })

  test('Blank title: adding a title of only spaces saves nothing', async ({ client, assert }) => {
    const response = await client
      .post('/api/todos')
      .loginAs(me)
      .withCsrfToken()
      .json({ title: '   ' })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'title', message: "Title can't be blank" }] })
    assert.equal(await savedCount(), 0)
  })

  test('saves nothing when the title is missing', async ({ client, assert }) => {
    const response = await client.post('/api/todos').loginAs(me).withCsrfToken().json({})

    response.assertStatus(422)
    assert.equal(await savedCount(), 0)
  })

  test('rejects a request without a CSRF token', async ({ client, assert }) => {
    const response = await client.post('/api/todos').loginAs(me).json({ title: 'Buy milk' })

    response.assertStatus(403)
    response.assertBodyContains({ errors: [{ code: 'E_BAD_CSRF_TOKEN' }] })
    assert.equal(await savedCount(), 0)
  })

  test('answers malformed JSON with a 400 and saves nothing', async ({ client, assert }) => {
    const response = await client
      .post('/api/todos')
      .loginAs(me)
      .withCsrfToken()
      .unsafeJson('{"title":')

    response.assertStatus(400)
    response.assertBody({ errors: [{ message: "The request body isn't valid JSON" }] })
    assert.equal(await savedCount(), 0)
  })
})

test.group('Rename a todo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Rename a todo: the list shows "Buy bread" instead', async ({ client, assert }) => {
    const todo = await add(client, 'Buy milk')

    const response = await change(client, todo.id, { title: 'Buy bread' })

    response.assertStatus(200)
    response.assertBodyContains({ data: { id: todo.id, title: 'Buy bread' } })
    assert.deepEqual(await titles(client), ['Buy bread'])
  })

  test('Blank title: renaming to only spaces keeps the old title', async ({ client, assert }) => {
    const todo = await add(client, 'Buy milk')

    const response = await change(client, todo.id, { title: '   ' })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'title', message: "Title can't be blank" }] })
    assert.deepEqual(await titles(client), ['Buy milk'])
  })

  test('answers 404 for a todo that does not exist', async ({ client }) => {
    const response = await change(client, 999999, { title: 'Buy bread' })

    response.assertStatus(404)
    response.assertBodyContains({ errors: [{ code: 'E_ROW_NOT_FOUND' }] })
  })

  test('answers 404 for an id beyond the database integer range', async ({ client }) => {
    const renamed = await change(client, 99_999_999_999, { title: 'Buy bread' })
    renamed.assertStatus(404)
    renamed.assertBodyContains({ errors: [{ code: 'E_ROW_NOT_FOUND' }] })

    const deleted = await client.delete('/api/todos/99999999999').loginAs(me).withCsrfToken()
    deleted.assertStatus(404)
  })

  test('Add a todo: spaces at either end of a title are removed, when renaming too', async ({
    client,
  }) => {
    const todo = await add(client, 'Buy milk')

    const response = await change(client, todo.id, { title: '  Buy  bread  ' })

    response.assertStatus(200)
    response.assertBodyContains({ data: { title: 'Buy  bread' } })
  })
})

test.group('Delete a todo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Delete: "Buy bread" is gone from the list', async ({ client, assert }) => {
    const bread = await add(client, 'Buy bread')
    await add(client, 'Buy milk')

    const response = await client.delete(`/api/todos/${bread.id}`).loginAs(me).withCsrfToken()

    response.assertStatus(204)
    assert.deepEqual(await titles(client), ['Buy milk'])
  })

  test('answers 404 for a todo that does not exist', async ({ client }) => {
    const response = await client.delete('/api/todos/999999').loginAs(me).withCsrfToken()
    response.assertStatus(404)
  })
})

test.group('Mark a todo done', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Toggle done: "Buy milk" is done, and can be marked not done again', async ({ client }) => {
    const todo = await add(client, 'Buy milk')

    const done = await change(client, todo.id, { done: true })
    done.assertStatus(200)
    done.assertBodyContains({ data: { title: 'Buy milk', done: true } })

    const undone = await change(client, todo.id, { done: false })
    undone.assertStatus(200)
    undone.assertBodyContains({ data: { title: 'Buy milk', done: false } })
  })

  test('rejects a done value that is not true or false', async ({ client, assert }) => {
    const todo = await add(client, 'Buy milk')

    const response = await change(client, todo.id, { done: 'yes' })

    response.assertStatus(422)
    const saved = await Todo.findOrFail(todo.id)
    assert.isFalse(saved.done)
  })
})

test.group('Order stays put', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test("Order stays put: renaming or marking done a todo lower in the list doesn't move it", async ({
    client,
    assert,
  }) => {
    const first = await add(client, 'First')
    const second = await add(client, 'Second')
    await add(client, 'Third')

    await change(client, first.id, { title: 'First, renamed' })
    await change(client, second.id, { done: true })

    assert.deepEqual(await titles(client), ['Third', 'Second', 'First, renamed'])
  })
})

test.group('Filter the list', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Filter: "Done" shows only the todos marked done', async ({ client, assert }) => {
    const milk = await add(client, 'Buy milk')
    await add(client, 'Buy bread')
    await change(client, milk.id, { done: true })

    assert.deepEqual(await titles(client, 'done'), ['Buy milk'])
    assert.deepEqual(await titles(client, 'open'), ['Buy bread'])
    assert.deepEqual(await titles(client, 'all'), ['Buy bread', 'Buy milk'])
  })

  test('Counts follow my changes: Done shows 1 and Open shows 4', async ({ client, assert }) => {
    const todos = []
    for (const title of ['A', 'B', 'C', 'D', 'E']) todos.push(await add(client, title))
    await change(client, todos[0].id, { done: true })
    await change(client, todos[1].id, { done: true })

    const before = await client.get('/api/todos').loginAs(me).qs({ filter: 'done' })
    before.assertBodyContains({ meta: { counts: { all: 5, open: 3, done: 2 } } })

    await change(client, todos[0].id, { done: false })

    const after = await client.get('/api/todos').loginAs(me).qs({ filter: 'done' })
    after.assertBodyContains({ meta: { counts: { all: 5, open: 4, done: 1 } } })
    assert.deepEqual(
      (after.body().data as { title: string }[]).map((todo) => todo.title),
      ['B']
    )
  })

  test('rejects an unknown filter', async ({ client }) => {
    const response = await client.get('/api/todos').loginAs(me).qs({ filter: 'someday' })

    response.assertStatus(422)
    response.assertBodyContains({ errors: [{ field: 'filter' }] })
  })
})

test.group("Errors don't reveal internals", (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test("A title the database can't store: I'm told it can't be saved, and nothing about the database", async ({
    client,
    assert,
  }) => {
    const added = await client
      .post('/api/todos')
      .loginAs(me)
      .withCsrfToken()
      .json({ title: 'Buy\u0000milk' })

    added.assertStatus(422)
    added.assertBodyContains({
      errors: [{ field: 'title', message: "Title contains a character that can't be saved" }],
    })
    assert.notMatch(added.text(), /insert|select|todos|stack/i)
    assert.equal(await savedCount(), 0)

    const todo = await add(client, 'Buy milk')
    const renamed = await change(client, todo.id, { title: 'Buy\u0000bread' })

    renamed.assertStatus(422)
    assert.notMatch(renamed.text(), /update|select|todos|stack/i)
    const saved = await Todo.findOrFail(todo.id)
    assert.equal(saved.title, 'Buy milk')
  })

  test("Errors don't reveal internals: a server error answers a generic message only", async ({
    client,
  }) => {
    /**
     * Force a genuine database failure: rename the table inside this test's
     * transaction (Postgres rolls schema changes back too), so the next query
     * fails with an error whose raw message contains the SQL statement.
     */
    await db.rawQuery('ALTER TABLE todos RENAME TO todos_hidden_for_this_test')

    const response = await client.get('/api/todos').loginAs(me)

    response.assertStatus(500)
    response.assertBody({ errors: [{ message: 'Internal server error' }] })
  })
})
