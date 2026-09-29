import { Ajv2020 } from 'ajv/dist/2020.js'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import router from '@adonisjs/core/services/router'
import { operations } from '#contract/operations'
import testUtils from '@adonisjs/core/services/test_utils'
import TodoTransformer from '#transformers/todo_transformer'
import UserTransformer from '#transformers/user_transformer'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 03, technical: the published API contract, and its enforcement.
 * Responses are checked against the published document with Ajv, a JSON
 * Schema validator independent of the server's own (VineJS) checks.
 */

type Doc = {
  openapi: string
  paths: Record<string, Record<string, { responses: Record<string, ResponseDoc> }>>
  components: { securitySchemes: Record<string, { in: string; name: string }> }
}
type ResponseDoc = { description: string; content?: { 'application/json': { schema: object } } }

/**
 * A client that knows only the document: it asserts that each answer's
 * status is documented for the operation, and that the body matches the
 * documented schema.
 */
class DocumentClient {
  readonly ajv = new Ajv2020({ strict: false, allErrors: true })

  constructor(
    readonly doc: Doc,
    readonly http: HttpSession,
    readonly assert: {
      fail(message: string): never
      isTrue(value: unknown, message?: string): void
    }
  ) {}

  async call(method: string, path: string, template: string, body?: unknown) {
    const response = await this.http.send(method.toUpperCase(), path, body)
    const documented = this.doc.paths[template]?.[method]?.responses[String(response.status)]
    if (!documented) {
      this.assert.fail(`${method} ${template} answered ${response.status}, which isn't documented`)
    }
    const schema = documented.content?.['application/json'].schema
    if (schema) {
      const valid = this.ajv.validate(schema, response.body)
      this.assert.isTrue(
        valid,
        `${method} ${template} ${response.status}: ${this.ajv.errorsText()} in ${JSON.stringify(response.body)}`
      )
    } else {
      this.assert.isTrue(
        response.body === '',
        `${method} ${template} ${response.status} has no body`
      )
    }
    return response
  }
}

async function readDocument() {
  const response = await fetch(`http://localhost:${process.env.PORT}/api/openapi.json`)
  return (await response.json()) as Doc
}

test.group('A published API contract', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Use the API from the document alone: sign in, add, list, change and delete todos, and tell the errors apart', async ({
    assert,
  }) => {
    const doc = await readDocument()
    assert.equal(doc.openapi, '3.1.0')
    assert.deepEqual(
      [doc.components.securitySchemes.session, doc.components.securitySchemes.csrf].map(
        ({ in: where, name }) => `${where}:${name}`
      ),
      ['cookie:adonis-session', 'header:X-XSRF-TOKEN']
    )
    const api = new DocumentClient(doc, HttpSession.forTestServer(), assert)

    const refused = await api.call('get', '/api/todos', '/api/todos')
    const signedUp = await api.call('post', '/api/signup', '/api/signup', {
      email: 'me@example.com',
      password: PASSWORD,
    })
    await api.call('delete', '/api/session', '/api/session')
    const signedIn = await api.call('post', '/api/session', '/api/session', {
      email: 'me@example.com',
      password: PASSWORD,
    })
    const added = await api.call('post', '/api/todos', '/api/todos', { title: 'Buy milk' })
    const { id } = (added.body as { data: { id: number } }).data
    const changed = await api.call('patch', `/api/todos/${id}`, '/api/todos/{id}', {
      title: 'Buy oat milk',
      done: true,
      priority: 'high',
    })
    const listed = await api.call('get', '/api/todos?filter=done', '/api/todos')
    const bad = await api.call('patch', `/api/todos/${id}`, '/api/todos/{id}', {
      priority: 'urgent',
    })
    const deleted = await api.call('delete', `/api/todos/${id}`, '/api/todos/{id}')
    const missing = await api.call('patch', `/api/todos/${id}`, '/api/todos/{id}', { done: false })

    /**
     * A genuine server failure: the table is renamed inside this test's
     * transaction (rolled back afterwards).
     */
    await db.rawQuery('ALTER TABLE todos RENAME TO todos_hidden_for_this_test')
    const broken = await api.call('get', '/api/todos', '/api/todos')

    assert.deepEqual(
      [refused, signedUp, signedIn, added, changed, listed, bad, deleted, missing, broken].map(
        (response) => response.status
      ),
      [401, 201, 200, 201, 200, 200, 422, 204, 404, 500]
    )
    assert.deepEqual(
      (listed.body as { data: { title: string; done: boolean; priority: string }[] }).data.map(
        ({ title, done, priority }) => ({ title, done, priority })
      ),
      [{ title: 'Buy oat milk', done: true, priority: 'high' }]
    )
    assert.deepEqual(
      [bad.body, missing.body, broken.body],
      [
        {
          errors: [
            {
              field: 'priority',
              message: 'Priority must be low, normal or high',
              rule: 'enum',
              meta: { choices: ['low', 'normal', 'high'] },
            },
          ],
        },
        { errors: [{ message: 'Row not found', code: 'E_ROW_NOT_FOUND' }] },
        { errors: [{ message: 'Internal server error' }] },
      ]
    )
  })

  test('the document describes a bad request, a missing todo and a server error separately', async ({
    assert,
  }) => {
    const doc = await readDocument()

    const responses = doc.paths['/api/todos/{id}'].patch.responses
    const described = ['422', '404', '500'].map((status) => responses[status].description)

    assert.equal(new Set(described).size, 3)
    assert.deepEqual(Object.keys(responses), [
      '200',
      '400',
      '401',
      '403',
      '404',
      '409',
      '422',
      '500',
      '503',
    ])
  })

  test('every /api route is in the contract, and every operation in the contract is a route', async ({
    assert,
  }) => {
    const routes = Object.values(router.toJSON())
      .flat()
      .filter((route) => route.pattern.startsWith('/api/') && route.name !== 'api_docs.show')
      .map((route) => route.name)
      .sort()

    assert.deepEqual(routes, Object.keys(operations).sort())
  })
})

test.group('The contract is enforced both ways: responses', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function signedIn() {
    await makePerson('me@example.com')
    const http = HttpSession.forTestServer()
    await http.signIn('me@example.com', PASSWORD)
    return http
  }

  test('The server builds a bad response: a todo without a title becomes a server error, not the broken todo', async ({
    assert,
    cleanup,
  }) => {
    const http = await signedIn()
    await http.request('POST', '/api/todos', { title: 'Buy milk' })

    /**
     * The bug: the transformer leaves out the title.
     */
    const toObject = TodoTransformer.prototype.toObject
    TodoTransformer.prototype.toObject = function (this: TodoTransformer) {
      const withoutTitle = Object.entries(toObject.call(this)).filter(([key]) => key !== 'title')
      return Object.fromEntries(withoutTitle) as ReturnType<typeof toObject>
    }
    cleanup(() => {
      TodoTransformer.prototype.toObject = toObject
    })

    const listed = await http.send('GET', '/api/todos')
    const added = await http.send('POST', '/api/todos', { title: 'Walk the dog' })

    assert.deepEqual(listed, {
      status: 500,
      body: { errors: [{ message: 'Internal server error' }] },
    })
    assert.deepEqual(added, {
      status: 500,
      body: { errors: [{ message: 'Internal server error' }] },
    })
  })

  test('The server builds a bad response: an extra field (a password hash) becomes a server error', async ({
    assert,
    cleanup,
  }) => {
    const toObject = UserTransformer.prototype.toObject
    UserTransformer.prototype.toObject = function (this: UserTransformer) {
      return { ...toObject.call(this), password: this.resource.password }
    }
    cleanup(() => {
      UserTransformer.prototype.toObject = toObject
    })
    await makePerson('me@example.com')
    const http = HttpSession.forTestServer()

    const response = await http.send('POST', '/api/session', {
      email: 'me@example.com',
      password: PASSWORD,
    })

    assert.deepEqual(response, {
      status: 500,
      body: { errors: [{ message: 'Internal server error' }] },
    })
  })
})
