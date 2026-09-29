import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'

/**
 * The README's API usage, followed with an ordinary HTTP client (fetch with
 * a cookie jar, like curl -b/-c): first GET for the cookies, sign up (change
 * 02), then send the XSRF token with every change.
 */
test.group('Everything is available as a JSON API', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Use the list without the browser: I can add, list, rename, complete and delete todos', async ({
    assert,
  }) => {
    const http = HttpSession.forTestServer()
    await http.signUp('me@example.com', 'correct horse battery')

    const milk = (await http.request('POST', '/api/todos', { title: 'Buy milk' })) as {
      data: { id: number }
    }
    const dog = (await http.request('POST', '/api/todos', { title: 'Walk the dog' })) as {
      data: { id: number }
    }
    await http.request('PATCH', `/api/todos/${milk.data.id}`, { title: 'Buy bread' })
    await http.request('PATCH', `/api/todos/${milk.data.id}`, { done: true })
    const done = (await http.request('GET', '/api/todos?filter=done')) as {
      data: { title: string; done: boolean }[]
      meta: unknown
    }
    const deleted = await http.send('DELETE', `/api/todos/${dog.data.id}`)

    assert.deepEqual(
      done.data.map(({ title, done: isDone }) => ({ title, done: isDone })),
      [{ title: 'Buy bread', done: true }]
    )
    assert.deepEqual(done.meta, { counts: { all: 2, open: 1, done: 1 } })
    assert.equal(deleted.status, 204)
    assert.deepEqual(await http.titles(), ['Buy bread'])
  })
})
