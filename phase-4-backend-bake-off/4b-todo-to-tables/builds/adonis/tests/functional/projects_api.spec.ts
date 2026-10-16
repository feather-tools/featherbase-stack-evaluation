import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 04, projects and title rules, through the JSON API. Every test runs
 * inside a transaction that is rolled back afterwards.
 */

type TodoBody = {
  id: number
  title: string
  done: boolean
  priority: string
  projectId: number | null
  titleProblem: string | null
}
type ProjectBody = { id: number; title: string; todoCount: number }

async function signedIn() {
  await makePerson('me@example.com')
  const http = HttpSession.forTestServer()
  await http.signIn('me@example.com', PASSWORD)
  return http
}

async function createProject(http: HttpSession, title: string) {
  const { data } = (await http.request('POST', '/api/projects', { title })) as { data: ProjectBody }
  return data
}

async function add(http: HttpSession, body: Record<string, unknown>) {
  const { data } = (await http.request('POST', '/api/todos', body)) as { data: TodoBody }
  return data
}

async function view(http: HttpSession, query: string) {
  const body = (await http.request('GET', `/api/todos?${query}`)) as {
    data: TodoBody[]
    meta: { counts: Record<string, number> }
  }
  return { titles: body.data.map((todo) => todo.title), counts: body.meta.counts }
}

async function projectTitles(http: HttpSession) {
  const { data } = (await http.request('GET', '/api/projects')) as { data: ProjectBody[] }
  return data.map(({ title, todoCount }) => ({ title, todoCount }))
}

test.group('Manage projects', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Create a project: "Home" appears in my projects', async ({ assert }) => {
    const http = await signedIn()

    const home = await createProject(http, 'Home')

    assert.equal(home.title, 'Home')
    assert.deepEqual(await projectTitles(http), [{ title: 'Home', todoCount: 0 }])
  })

  test('renaming a project changes its title, and deleting an empty one removes it', async ({
    assert,
  }) => {
    const http = await signedIn()
    const home = await createProject(http, 'Home')
    const errands = await createProject(http, 'Errands')

    await http.request('PATCH', `/api/projects/${home.id}`, { title: 'House' })
    const deleted = await http.send('DELETE', `/api/projects/${errands.id}`)

    assert.equal(deleted.status, 204)
    assert.deepEqual(await projectTitles(http), [{ title: 'House', todoCount: 0 }])
  })

  test('Delete a busy project: it is not deleted, I am told it still has todos, and nothing changes', async ({
    assert,
  }) => {
    const http = await signedIn()
    const errands = await createProject(http, 'Errands')
    await add(http, { title: 'Buy milk', projectId: errands.id })

    const deleted = await http.send('DELETE', `/api/projects/${errands.id}`)

    assert.deepEqual(deleted, {
      status: 409,
      body: {
        errors: [
          {
            message: '“Errands” still has todos. Move or delete them first.',
            code: 'E_PROJECT_NOT_EMPTY',
          },
        ],
      },
    })
    assert.deepEqual(await projectTitles(http), [{ title: 'Errands', todoCount: 1 }])
    assert.deepEqual(await view(http, `project=${errands.id}`).then((result) => result.titles), [
      'Buy milk',
    ])
  })

  test('Delete a busy project: the database refuses too, if a todo is moved in at the last moment', async ({
    assert,
  }) => {
    const errands = await Project.create({ title: 'Errands' })
    await Todo.create({ title: 'Buy milk', done: false, projectId: errands.id })

    await assert.rejects(() => db.from('projects').where('id', errands.id).delete())
  })
})

test.group('Put todos in projects', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Move a todo: "Buy milk" moves from "Home" to "Errands" with its title, priority and done state unchanged', async ({
    assert,
  }) => {
    const http = await signedIn()
    const home = await createProject(http, 'Home')
    const errands = await createProject(http, 'Errands')
    const milk = await add(http, { title: 'Buy milk', priority: 'high', projectId: home.id })
    await http.request('PATCH', `/api/todos/${milk.id}`, { done: true })

    const moved = (await http.request('PATCH', `/api/todos/${milk.id}`, {
      projectId: errands.id,
    })) as { data: TodoBody }

    assert.deepEqual(
      {
        title: moved.data.title,
        priority: moved.data.priority,
        done: moved.data.done,
        projectId: moved.data.projectId,
      },
      { title: 'Buy milk', priority: 'high', done: true, projectId: errands.id }
    )
    assert.deepEqual(await view(http, `project=${errands.id}`).then((result) => result.titles), [
      'Buy milk',
    ])
    assert.deepEqual(await view(http, `project=${home.id}`).then((result) => result.titles), [])
  })

  test('taking a todo out of its project puts it under "No project"', async ({ assert }) => {
    const http = await signedIn()
    const home = await createProject(http, 'Home')
    const milk = await add(http, { title: 'Buy milk', projectId: home.id })
    await add(http, { title: 'Walk the dog' })

    await http.request('PATCH', `/api/todos/${milk.id}`, { projectId: null })

    assert.deepEqual(await view(http, 'project=none').then((result) => result.titles), [
      'Walk the dog',
      'Buy milk',
    ])
  })

  test('moving a todo to a project that does not exist is refused', async ({ assert }) => {
    const http = await signedIn()
    const milk = await add(http, { title: 'Buy milk' })

    const moved = await http.send('PATCH', `/api/todos/${milk.id}`, { projectId: 999999 })

    assert.deepEqual(moved, {
      status: 422,
      body: {
        errors: [{ field: 'projectId', message: 'No such project', rule: 'database.exists' }],
      },
    })
  })
})

test.group('View by project', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('One project\'s open work: choosing "Errands" and "Open" shows only open todos in "Errands", with counts for "Errands"', async ({
    assert,
  }) => {
    const http = await signedIn()
    const errands = await createProject(http, 'Errands')
    const home = await createProject(http, 'Home')
    const stamps = await add(http, { title: 'Buy stamps', projectId: errands.id })
    await add(http, { title: 'Buy milk', projectId: errands.id })
    await add(http, { title: 'Post the letter', projectId: errands.id })
    await add(http, { title: 'Water plants', projectId: home.id })
    await add(http, { title: 'Call Sam' })
    await http.request('PATCH', `/api/todos/${stamps.id}`, { done: true })

    const errandsOpen = await view(http, `project=${errands.id}&filter=open`)

    assert.deepEqual(errandsOpen, {
      titles: ['Post the letter', 'Buy milk'],
      counts: { all: 3, open: 2, done: 1 },
    })
    assert.deepEqual(await view(http, 'project=none&filter=all'), {
      titles: ['Call Sam'],
      counts: { all: 1, open: 1, done: 0 },
    })
    assert.deepEqual(await view(http, 'filter=all').then((result) => result.counts), {
      all: 5,
      open: 4,
      done: 1,
    })
  })
})

test.group('Titles follow clear rules', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("A title that's too long: a 201-character title isn't saved, and I'm told why", async ({
    assert,
  }) => {
    const http = await signedIn()

    const added = await http.send('POST', '/api/todos', { title: 'a'.repeat(201) })
    const project = await http.send('POST', '/api/projects', { title: 'p'.repeat(201) })

    const tooLong = {
      status: 422,
      body: {
        errors: [
          {
            field: 'title',
            message: "Title can't be longer than 200 characters (this one has 201)",
            rule: 'maxCharacters',
          },
        ],
      },
    }
    assert.deepEqual(added, tooLong)
    assert.deepEqual(project, tooLong)
    assert.lengthOf(await Todo.all(), 0)
    assert.lengthOf(await Project.all(), 0)
  })

  test('Emoji count as characters: a 200-character title that includes emoji is saved exactly as typed', async ({
    assert,
  }) => {
    const http = await signedIn()
    const title = `${'a'.repeat(195)}🥛👍🏽👨‍👩‍👧🇮🇳é`

    const todo = await add(http, { title })
    const project = await createProject(http, title)

    assert.equal(todo.title, title)
    assert.equal(project.title, title)
    assert.equal(await Todo.findOrFail(todo.id).then((result) => result.title), title)
  })

  test('a title with a line break inside is refused', async ({ assert }) => {
    const http = await signedIn()

    const added = await http.send('POST', '/api/todos', { title: 'Buy\nmilk' })

    assert.deepEqual(added, {
      status: 422,
      body: {
        errors: [
          { field: 'title', message: "Title can't contain line breaks", rule: 'noLineBreaks' },
        ],
      },
    })
  })

  test('existing todos whose titles break the rules are listed to fix, not changed', async ({
    assert,
  }) => {
    const long = 'x'.repeat(250)
    const now = new Date()
    await db.table('todos').multiInsert([
      { title: long, done: false, created_at: now, updated_at: now },
      { title: 'Buy\nmilk', done: true, created_at: now, updated_at: now },
      { title: 'Fine', done: false, created_at: now, updated_at: now },
    ])
    const http = await signedIn()

    const { data } = (await http.request('GET', '/api/todos/titles-to-fix')) as {
      data: TodoBody[]
    }

    assert.sameDeepMembers(
      data.map(({ title, titleProblem }) => ({ title, titleProblem })),
      [
        {
          title: long,
          titleProblem: "Title can't be longer than 200 characters (this one has 250)",
        },
        { title: 'Buy\nmilk', titleProblem: "Title can't contain line breaks" },
      ]
    )
    const stored = await db.from('todos').select('title').orderBy('id')
    assert.deepEqual(
      stored.map((row) => row.title),
      [long, 'Buy\nmilk', 'Fine']
    )

    const brokenId = data.find((todo) => todo.title === 'Buy\nmilk')!.id
    const toggled = await http.send('PATCH', `/api/todos/${brokenId}`, { done: false })
    await http.request('PATCH', `/api/todos/${brokenId}`, { title: 'Buy milk' })
    const after = (await http.request('GET', '/api/todos/titles-to-fix')) as { data: TodoBody[] }

    assert.equal(toggled.status, 200)
    assert.deepEqual(
      after.data.map((todo) => todo.title),
      [long]
    )
  })
})

test.group("Errors don't reveal internals: ids beyond the database's range", (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('a projectId, version or project view beyond the integer range is a client error, not a server error', async ({
    assert,
  }) => {
    const http = await signedIn()
    const milk = await add(http, { title: 'Buy milk' })

    const moved = await http.send('PATCH', `/api/todos/${milk.id}`, { projectId: 99_999_999_999 })
    const versioned = await http.send('PATCH', `/api/todos/${milk.id}`, { version: 99_999_999_999 })
    const listed = await http.send('GET', '/api/todos?project=9999999999')

    assert.deepEqual([moved.status, versioned.status, listed.status], [422, 422, 200])
    assert.deepEqual(listed.body, { data: [], meta: { counts: { all: 0, open: 0, done: 0 } } })
  })
})
