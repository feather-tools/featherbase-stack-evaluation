import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { HttpSession } from '#tests/support/http_session'
import { PASSWORD, makePerson } from '#tests/support/people'

/**
 * Change 06, app layout, through the JSON API: stars (per person, in the
 * order starred), moving several tasks at once, and each project's open and
 * done counts. Every test runs inside a transaction that is rolled back
 * afterwards.
 */

type ProjectBody = {
  id: number
  title: string
  todoCount: number
  openCount: number
  doneCount: number
}

async function signedIn(email = 'me@example.com') {
  await makePerson(email)
  const http = HttpSession.forTestServer()
  await http.signIn(email, PASSWORD)
  return http
}

async function starredTitles(http: HttpSession) {
  const { data } = (await http.request('GET', '/api/stars')) as { data: ProjectBody[] }
  return data.map((project) => project.title)
}

test.group('Star projects as tabs', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Pin a project: starring "Home" makes it one of my starred projects, once, however often I star it', async ({
    assert,
  }) => {
    const http = await signedIn()
    const home = await Project.create({ title: 'Home' })

    const first = await http.send('PUT', `/api/projects/${home.id}/star`)
    const again = await http.send('PUT', `/api/projects/${home.id}/star`)

    assert.deepEqual([first.status, again.status], [204, 204])
    assert.deepEqual(await starredTitles(http), ['Home'])
    const stars = await db.from('project_stars').select('project_id')
    assert.deepEqual(stars, [{ project_id: home.id }])
  })

  test('Tabs are in the order I starred them, and unstarring removes only that star', async ({
    assert,
  }) => {
    const http = await signedIn()
    const [errands, home, garden] = await Project.createMany([
      { title: 'Errands' },
      { title: 'Home' },
      { title: 'Garden' },
    ])
    await http.request('PUT', `/api/projects/${home.id}/star`)
    await http.request('PUT', `/api/projects/${garden.id}/star`)
    await http.request('PUT', `/api/projects/${errands.id}/star`)
    assert.deepEqual(await starredTitles(http), ['Home', 'Garden', 'Errands'])

    const unstar = await http.send('DELETE', `/api/projects/${garden.id}/star`)
    const unstarAgain = await http.send('DELETE', `/api/projects/${garden.id}/star`)

    assert.deepEqual([unstar.status, unstarAgain.status], [204, 204])
    assert.deepEqual(await starredTitles(http), ['Home', 'Errands'])
    const projects = await Project.query().orderBy('id')
    assert.deepEqual(
      projects.map(({ title }) => title),
      ['Errands', 'Home', 'Garden']
    )
  })

  test('Someone else\'s stars: Sam starring "Errands" doesn\'t star it for me', async ({
    assert,
  }) => {
    const errands = await Project.create({ title: 'Errands' })
    const sam = await signedIn('sam@example.com')
    await sam.request('PUT', `/api/projects/${errands.id}/star`)
    const me = await signedIn('me@example.com')

    assert.deepEqual(await starredTitles(me), [])
    assert.deepEqual(await starredTitles(sam), ['Errands'])
  })

  test('Deleting a project removes its stars, and nothing else changes', async ({ assert }) => {
    const http = await signedIn()
    const [garden, home] = await Project.createMany([{ title: 'Garden' }, { title: 'Home' }])
    await http.request('PUT', `/api/projects/${garden.id}/star`)
    await http.request('PUT', `/api/projects/${home.id}/star`)

    await http.request('DELETE', `/api/projects/${garden.id}`)

    assert.deepEqual(await starredTitles(http), ['Home'])
    const stars = await db.from('project_stars').select('project_id')
    assert.deepEqual(stars, [{ project_id: home.id }])
  })

  test('Starring a project that does not exist answers 404 and stars nothing', async ({
    assert,
  }) => {
    const http = await signedIn()

    const star = await http.send('PUT', '/api/projects/424242/star')
    const unstar = await http.send('DELETE', '/api/projects/424242/star')

    assert.deepEqual(
      [star.status, unstar.status, star.body],
      [404, 404, { errors: [{ message: 'Row not found', code: 'E_ROW_NOT_FOUND' }] }]
    )
    assert.deepEqual(await db.from('project_stars').select('*'), [])
  })

  test('Signed out, stars are refused (401)', async ({ assert }) => {
    const home = await Project.create({ title: 'Home' })
    const http = HttpSession.forTestServer()

    const list = await http.send('GET', '/api/stars')
    const star = await http.send('PUT', `/api/projects/${home.id}/star`)

    assert.deepEqual([list.status, star.status], [401, 401])
  })
})

test.group('Move tasks easily', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Move several: "Buy milk" and "Renew passport" moved to My tasks both have no project, and only that changed', async ({
    assert,
  }) => {
    const http = await signedIn()
    const me = await db.from('users').where('email', 'me@example.com').firstOrFail()
    const errands = await Project.create({ title: 'Errands' })
    const milk = await Todo.create({
      title: 'Buy milk',
      done: true,
      priority: 'high',
      projectId: errands.id,
    })
    const passport = await Todo.create({ title: 'Renew passport', projectId: errands.id })
    const before = await Todo.query().orderBy('id')

    const moved = await http.send('POST', '/api/todos/move', {
      ids: [milk.id, passport.id],
      projectId: null,
    })

    assert.equal(moved.status, 200)
    const after = await Todo.query().orderBy('id')
    assert.deepEqual(
      after.map((todo) => ({
        title: todo.title,
        done: todo.done,
        priority: todo.priority,
        projectId: todo.projectId,
        version: todo.version,
        lastChangedById: todo.lastChangedById,
        createdAt: todo.createdAt.toISO(),
      })),
      before.map((todo) => ({
        title: todo.title,
        done: todo.done,
        priority: todo.priority,
        projectId: null,
        version: todo.version + 1,
        lastChangedById: me.id,
        createdAt: todo.createdAt.toISO(),
      }))
    )
    assert.deepEqual(
      (moved.body as { data: { title: string; projectId: number | null }[] }).data.map(
        ({ title, projectId }) => ({ title, projectId })
      ),
      [
        { title: 'Renew passport', projectId: null },
        { title: 'Buy milk', projectId: null },
      ]
    )
  })

  test('Move several into a project: both are in "Home"', async ({ assert }) => {
    const http = await signedIn()
    const home = await Project.create({ title: 'Home' })
    const [milk, passport] = await Todo.createMany([
      { title: 'Buy milk' },
      { title: 'Renew passport' },
    ])

    await http.request('POST', '/api/todos/move', {
      ids: [milk.id, passport.id],
      projectId: home.id,
    })

    const stored = await Todo.query().orderBy('id')
    assert.deepEqual(
      stored.map(({ title, projectId }) => ({ title, projectId })),
      [
        { title: 'Buy milk', projectId: home.id },
        { title: 'Renew passport', projectId: home.id },
      ]
    )
  })

  test('Moving several where one no longer exists moves none of them (404)', async ({ assert }) => {
    const http = await signedIn()
    const home = await Project.create({ title: 'Home' })
    const milk = await Todo.create({ title: 'Buy milk' })

    const moved = await http.send('POST', '/api/todos/move', {
      ids: [milk.id, 424242],
      projectId: home.id,
    })

    assert.deepEqual(moved, {
      status: 404,
      body: { errors: [{ message: 'Row not found', code: 'E_ROW_NOT_FOUND' }] },
    })
    await milk.refresh()
    assert.isNull(milk.projectId)
  })

  test('Moving with bad input is refused (422) and moves nothing', async ({ assert }) => {
    const http = await signedIn()
    const milk = await Todo.create({ title: 'Buy milk' })

    const none = await http.send('POST', '/api/todos/move', { ids: [], projectId: null })
    const noProject = await http.send('POST', '/api/todos/move', { ids: [milk.id] })
    const unknown = await http.send('POST', '/api/todos/move', {
      ids: [milk.id],
      projectId: 424242,
    })
    const twice = await http.send('POST', '/api/todos/move', {
      ids: [milk.id, milk.id],
      projectId: null,
    })

    const messages = [none, noProject, unknown, twice].map((response) => ({
      status: response.status,
      messages: (response.body as { errors: { message: string }[] }).errors.map(
        (error) => error.message
      ),
    }))
    assert.deepEqual(messages, [
      { status: 422, messages: ['Choose the todos to move'] },
      { status: 422, messages: ['Project must be a project id or null'] },
      { status: 422, messages: ['No such project'] },
      { status: 422, messages: ['Each todo can be listed once'] },
    ])
    await milk.refresh()
    assert.isNull(milk.projectId)
  })
})

test.group('Move tasks easily: ids that are not todo ids', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Moving with an id that is a fraction, not a number, or beyond the id range is refused (422) with the published error body, and moves nothing', async ({
    assert,
  }) => {
    const http = await signedIn()
    const milk = await Todo.create({ title: 'Buy milk' })

    const answers = []
    for (const bad of [1.5, 'x', 2147483648]) {
      answers.push(
        await http.send('POST', '/api/todos/move', { ids: [milk.id, bad], projectId: null })
      )
    }

    const item = (rule: string, extra: Record<string, unknown> = {}) => ({
      status: 422,
      body: {
        errors: [
          { message: 'Ids must be a list of todo ids', rule, field: 'ids.1', ...extra, index: 1 },
        ],
      },
    })
    assert.deepEqual(answers, [
      item('withoutDecimals'),
      item('number'),
      item('max', { meta: { max: 2147483647 } }),
    ])
    await milk.refresh()
    assert.isNull(milk.projectId)
  })
})

test.group('Projects page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Each project has its open and done counts', async ({ assert }) => {
    const http = await signedIn()
    const [home] = await Project.createMany([{ title: 'Home' }, { title: 'Garden' }])
    await Todo.createMany([
      { title: 'Call the plumber', projectId: home.id },
      { title: 'Sort old photos', projectId: home.id },
      { title: 'Pay electricity bill', projectId: home.id, done: true },
      { title: 'Book dentist' },
    ])

    const { data } = (await http.request('GET', '/api/projects')) as { data: ProjectBody[] }

    assert.deepEqual(
      data.map(({ title, todoCount, openCount, doneCount }) => ({
        title,
        todoCount,
        openCount,
        doneCount,
      })),
      [
        { title: 'Garden', todoCount: 0, openCount: 0, doneCount: 0 },
        { title: 'Home', todoCount: 3, openCount: 2, doneCount: 1 },
      ]
    )
  })
})
