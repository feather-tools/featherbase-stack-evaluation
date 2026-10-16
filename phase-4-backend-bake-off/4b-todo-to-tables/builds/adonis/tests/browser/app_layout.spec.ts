/// <reference lib="dom" />
import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import type { Locator, Page } from 'playwright'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { PASSWORD, makePerson } from '#tests/support/people'
import { chooseTaskAction, openAccountMenu, priorityOf, signOut } from '#tests/support/task_row'

/**
 * Change 06, app layout, in the browser: one test per scenario, found by
 * role and accessible name, with exact values. Every test runs inside a
 * transaction that is rolled back afterwards.
 */

function list(page: Page) {
  return page.getByRole('list', { name: 'Todos', exact: true })
}

function row(page: Page, title: string) {
  return list(page)
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

async function titles(page: Page) {
  return list(page).locator('.todo__title').allTextContents()
}

function sidebar(page: Page) {
  return page.getByRole('navigation', { name: 'Sidebar' })
}

function tabs(page: Page) {
  return page.getByRole('navigation', { name: 'Starred projects' })
}

async function tabNames(page: Page) {
  if ((await tabs(page).count()) === 0) return []
  return tabs(page).getByRole('link').allTextContents()
}

async function add(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(title)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await row(page, title).waitFor()
}

/**
 * The box a locator occupies on screen.
 */
async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error(`${locator} is not on screen`)
  return found
}

async function isFocused(locator: Locator) {
  return locator.evaluate((element) => element === document.activeElement)
}

/**
 * Wait until focus is on `target`, then until the page has settled, and
 * check focus is still there (and so never on nothing).
 */
async function focusSettlesOn(target: Locator, assert: { isTrue(v: boolean, m?: string): void }) {
  await target.waitFor()
  await target
    .page()
    .waitForFunction((element) => element === document.activeElement, await target.elementHandle())
  await target.page().waitForLoadState('networkidle')
  await target.page().waitForTimeout(300)
  assert.isTrue(await isFocused(target), `focus stays on ${target}`)
}

async function opacityOf(locator: Locator) {
  return locator.evaluate((element) => Number(getComputedStyle(element).opacity))
}

/**
 * Wait until the element's opacity (which fades) is `value`.
 */
async function opacityBecomes(locator: Locator, value: number) {
  await locator
    .page()
    .waitForFunction(
      ([element, expected]) => Number(getComputedStyle(element as Element).opacity) === expected,
      [await locator.elementHandle(), value] as const
    )
}

test.group('The app shell', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('See the shell: the sidebar runs the full height with My tasks, All tasks, Projects and each project with its open count; the top bar sits beside it; the tabs sit at the top of the body', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const me = await makePerson()
    const [errands, home] = await Project.createMany([{ title: 'Errands' }, { title: 'Home' }])
    await Todo.createMany([
      { title: 'Buy milk', projectId: errands.id },
      { title: 'Renew passport', projectId: errands.id },
      { title: 'Pay electricity bill', projectId: home.id, done: true },
      { title: 'Book dentist' },
    ])
    await db
      .table('project_stars')
      .insert({ user_id: me.id, project_id: home.id, created_at: new Date() })
    await browserContext.loginAs(me)
    const page = await visit('/')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()

    const links = sidebar(page).getByRole('link')
    assert.deepEqual(await links.allTextContents(), [
      'My tasks',
      'All tasks',
      'Projects',
      'Errands',
      'Home',
    ])
    const counts: Record<string, string | null> = {}
    for (const name of ['My tasks', 'All tasks', 'Errands', 'Home']) {
      const id = await sidebar(page)
        .getByRole('link', { name, exact: true })
        .getAttribute('aria-describedby')
      counts[name] = await page.locator(`#${id}`).textContent()
    }
    assert.deepEqual(counts, {
      'My tasks': '1 open',
      'All tasks': '3 open',
      'Errands': '2 open',
      'Home': '0 open',
    })

    // The sidebar, with the app name at its top, runs the full height.
    const aside = await box(page.locator('aside').filter({ has: sidebar(page) }))
    assert.deepEqual({ top: aside.y, height: aside.height }, { top: 0, height: 900 })
    const appName = await box(page.locator('aside').getByRole('link', { name: 'Todos' }))
    const views = await box(sidebar(page))
    assert.isTrue(appName.y < views.y, 'the app name is above the views')

    // The top bar sits beside the sidebar, over the body only, and holds
    // the account button.
    const topBar = await box(page.getByRole('banner'))
    assert.isTrue(topBar.x >= aside.x + aside.width, 'the top bar starts right of the sidebar')
    assert.equal(topBar.y, 0)
    await page.getByRole('banner').getByRole('button', { name: 'Account menu' }).waitFor()

    // Inside the body, from the top: tabs, the title and filters, the add
    // box, the list.
    const main = page.getByRole('main')
    const order = [
      await box(main.getByRole('navigation', { name: 'Starred projects' })),
      await box(main.getByRole('heading', { name: 'My tasks', level: 1 })),
      await box(main.getByRole('navigation', { name: 'Filter todos' })),
      await box(main.getByRole('textbox', { name: 'New todo title' })),
      await box(list(page)),
    ].map(({ y }) => y)
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b)
    )
    assert.deepEqual(await tabNames(page), ['Home'])
  })
})

test.group('My tasks and All tasks', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Add a personal task: "Book dentist" added in My tasks has no project, shows in My tasks, and shows in All tasks labelled "My tasks"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    await Todo.create({ title: 'Buy milk', projectId: errands.id })
    const page = await visit('/')

    await add(page, 'Book dentist')

    const [todo] = await Todo.query().where('title', 'Book dentist')
    assert.isNull(todo.projectId)
    assert.deepEqual(await titles(page), ['Book dentist'])
    await sidebar(page).getByRole('link', { name: 'All tasks', exact: true }).click()
    await page.getByRole('heading', { name: 'All tasks', level: 1 }).waitFor()
    assert.deepEqual(await titles(page), ['Book dentist', 'Buy milk'])
    assert.equal(await row(page, 'Book dentist').locator('[data-where]').textContent(), 'My tasks')
    assert.equal(await row(page, 'Buy milk').locator('[data-where]').textContent(), 'Errands')
  })

  test('adding in All tasks adds a task with no project', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/all')

    await add(page, 'Call Sam')

    const [todo] = await Todo.all()
    assert.isNull(todo.projectId)
  })

  test('Add inside a project: "Buy milk" added while viewing "Errands" is in "Errands"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    const page = await visit('/')

    await sidebar(page).getByRole('link', { name: 'Errands', exact: true }).click()
    await page.getByRole('heading', { name: 'Errands', level: 1 }).waitFor()
    await add(page, 'Buy milk')

    const [todo] = await Todo.all()
    assert.equal(todo.projectId, errands.id)
    assert.deepEqual(await titles(page), ['Buy milk'])
  })
})

test.group('Projects page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Create a project: "Garden" made with New project appears on the Projects page and in the sidebar', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.createMany([
      { title: 'Call the plumber', projectId: home.id },
      { title: 'Pay electricity bill', projectId: home.id, done: true },
    ])
    const page = await visit('/')

    await sidebar(page).getByRole('link', { name: 'Projects', exact: true }).click()
    await page.getByRole('heading', { name: 'Projects', level: 1 }).waitFor()
    await page.getByRole('button', { name: 'New project', exact: true }).click()
    await page.getByRole('textbox', { name: 'New project title', exact: true }).fill('Garden')
    await page.getByRole('button', { name: 'Create project', exact: true }).click()

    const projects = page.getByRole('main').getByRole('list', { name: 'Projects' })
    await projects.getByRole('link', { name: 'Garden', exact: true }).waitFor()
    const counts: string[] = []
    for (const name of ['Garden', 'Home']) {
      const id = await projects
        .getByRole('link', { name, exact: true })
        .getAttribute('aria-describedby')
      counts.push(`${name}: ${await page.locator(`#${id}`).textContent()}`)
    }
    assert.deepEqual(counts, ['Garden: 0 open · 0 done', 'Home: 1 open · 1 done'])
    await sidebar(page).getByRole('link', { name: 'Garden', exact: true }).waitFor()
    const stored = await Project.query().orderBy('id')
    assert.deepEqual(
      stored.map(({ title }) => title),
      ['Home', 'Garden']
    )

    // Choosing a project there shows its tasks.
    await projects.getByRole('link', { name: 'Home', exact: true }).click()
    await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor()
    assert.deepEqual(await titles(page), ['Pay electricity bill', 'Call the plumber'])
  })
})

test.group('Star projects as tabs', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Pin a project: starring "Home" puts a "Home" tab at the top of the body, still there after I sign out and back in', async ({
    visit,
    assert,
  }) => {
    await makePerson('me@example.com')
    await Project.createMany([{ title: 'Errands' }, { title: 'Home' }])
    const page = await visit('/login')
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('me@example.com')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()
    assert.deepEqual(await tabNames(page), [])

    const star = sidebar(page).getByRole('button', { name: 'Star Home', exact: true })
    assert.equal(await star.getAttribute('aria-pressed'), 'false')
    await star.click()

    await tabs(page).getByRole('link', { name: 'Home', exact: true }).waitFor()
    assert.deepEqual(await tabNames(page), ['Home'])
    assert.equal(
      await sidebar(page)
        .getByRole('button', { name: 'Unstar Home', exact: true })
        .getAttribute('aria-pressed'),
      'true'
    )
    const main = await box(page.getByRole('main'))
    const tabBar = await box(tabs(page))
    assert.isTrue(tabBar.y >= main.y && tabBar.x >= main.x, 'the tabs are inside the body')

    await signOut(page)
    await page.waitForURL((url) => url.pathname === '/login')
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('me@example.com')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()
    assert.deepEqual(await tabNames(page), ['Home'])

    // The tab opens the project.
    await tabs(page).getByRole('link', { name: 'Home', exact: true }).click()
    await page.getByRole('heading', { name: 'Home', level: 1 }).waitFor()
    assert.equal(
      await tabs(page)
        .getByRole('link', { name: 'Home', exact: true })
        .getAttribute('aria-current'),
      'page'
    )
  })

  test('Someone else\'s stars: Sam starring "Errands" shows no "Errands" tab for me', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const sam = await makePerson('sam@example.com')
    const me = await makePerson('me@example.com')
    const errands = await Project.create({ title: 'Errands' })
    await db
      .table('project_stars')
      .insert({ user_id: sam.id, project_id: errands.id, created_at: new Date() })
    await browserContext.loginAs(me)

    const page = await visit('/')
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()

    assert.deepEqual(await tabNames(page), [])
    assert.equal(
      await sidebar(page)
        .getByRole('button', { name: 'Star Errands', exact: true })
        .getAttribute('aria-pressed'),
      'false'
    )
  })

  test('tabs are in the order I starred them, and closing a tab unstars it without changing the project; focus moves to the next tab', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const me = await makePerson()
    const [errands, home, garden] = await Project.createMany([
      { title: 'Errands' },
      { title: 'Home' },
      { title: 'Garden' },
    ])
    const at = (second: number) => new Date(Date.UTC(2026, 8, 1, 9, 0, second))
    await db.table('project_stars').multiInsert([
      { user_id: me.id, project_id: home.id, created_at: at(1) },
      { user_id: me.id, project_id: garden.id, created_at: at(2) },
      { user_id: me.id, project_id: errands.id, created_at: at(3) },
    ])
    await Todo.create({ title: 'Buy milk', projectId: garden.id })
    await browserContext.loginAs(me)
    const page = await visit('/')
    await tabs(page).waitFor()
    assert.deepEqual(await tabNames(page), ['Home', 'Garden', 'Errands'])

    await tabs(page).getByRole('button', { name: 'Unstar Garden', exact: true }).click()

    await focusSettlesOn(
      tabs(page).getByRole('button', { name: 'Unstar Errands', exact: true }),
      assert
    )
    assert.deepEqual(await tabNames(page), ['Home', 'Errands'])
    const [project] = await Project.query().where('id', garden.id).withCount('todos')
    assert.deepEqual([project.title, Number(project.$extras.todos_count)], ['Garden', 1])

    // Closing the last tab: focus goes to the view's title.
    await tabs(page).getByRole('button', { name: 'Unstar Errands', exact: true }).click()
    await focusSettlesOn(
      tabs(page).getByRole('button', { name: 'Unstar Home', exact: true }),
      assert
    )
    await tabs(page).getByRole('button', { name: 'Unstar Home', exact: true }).click()
    await focusSettlesOn(page.getByRole('heading', { name: 'My tasks', level: 1 }), assert)
    assert.deepEqual(await tabNames(page), [])
  })
})

test.group('Filters above every list', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Filter a project: choosing Open in "Home" shows only open tasks in "Home", with counts for "Home"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.createMany([
      { title: 'Call the plumber', projectId: home.id },
      { title: 'Sort old photos', projectId: home.id },
      { title: 'Pay electricity bill', projectId: home.id, done: true },
      { title: 'Book dentist' },
    ])
    const page = await visit(`/projects/${home.id}`)

    await page.getByRole('link', { name: 'Open 2', exact: true }).click()

    await page.waitForURL((url) => url.search === '?filter=open')
    assert.deepEqual(await titles(page), ['Sort old photos', 'Call the plumber'])
    const filters = page.getByRole('navigation', { name: 'Filter todos' }).getByRole('link')
    assert.deepEqual(await filters.allTextContents(), ['All 3', 'Open 2', 'Done 1'])
    assert.equal(
      await page.getByRole('link', { name: 'Open 2', exact: true }).getAttribute('aria-current'),
      'page'
    )
  })

  test('My tasks and All tasks have the filters too, counted for that view', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.createMany([
      { title: 'Call the plumber', projectId: home.id },
      { title: 'Book dentist' },
      { title: 'Reply to Sam', done: true },
    ])
    const page = await visit('/')
    const filters = page.getByRole('navigation', { name: 'Filter todos' }).getByRole('link')
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()
    assert.deepEqual(await filters.allTextContents(), ['All 2', 'Open 1', 'Done 1'])

    await sidebar(page).getByRole('link', { name: 'All tasks', exact: true }).click()
    await page.getByRole('link', { name: 'All 3', exact: true }).waitFor()
    assert.deepEqual(await filters.allTextContents(), ['All 3', 'Open 2', 'Done 1'])
  })
})

test.group('Priority at a glance', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Change priority in one click: choosing the "Normal" badge on "Buy milk" makes it "High", it stands out, and the change is saved', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.createMany([
      { title: 'Buy milk', priority: 'normal' },
      { title: 'Walk the dog', priority: 'normal' },
    ])
    const page = await visit('/')
    const milk = row(page, 'Buy milk')
    assert.isNull(await milk.getAttribute('data-stands-out'))

    await milk.getByRole('button', { name: 'Priority: Normal', exact: true }).click()

    await milk.getByRole('button', { name: 'Priority: High', exact: true }).waitFor()
    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    const [todo] = await Todo.query().where('title', 'Buy milk')
    assert.equal(todo.priority, 'high')
    assert.equal(await milk.getAttribute('data-stands-out'), 'true')
    const barOf = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).boxShadow)
    assert.notEqual(await barOf(milk), await barOf(row(page, 'Walk the dog')))
    assert.equal(await milk.getByRole('button', { name: 'Priority: High' }).textContent(), 'High')
  })

  test('the badge cycles Low → Normal → High → Low, and each badge has its icon and word', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk', priority: 'low' })
    const page = await visit('/')
    const milk = row(page, 'Buy milk')

    const seen: { level?: string; word: string | null; icon: number }[] = []
    for (const next of ['Normal', 'High', 'Low']) {
      const badge = milk.getByRole('button', { name: /^Priority: / })
      seen.push({
        level: await priorityOf(milk),
        word: await badge.textContent(),
        icon: await badge.locator('svg').count(),
      })
      await badge.click()
      await milk.getByRole('button', { name: `Priority: ${next}`, exact: true }).waitFor()
      await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    }

    assert.deepEqual(seen, [
      { level: 'Low', word: 'Low', icon: 1 },
      { level: 'Normal', word: 'Normal', icon: 1 },
      { level: 'High', word: 'High', icon: 1 },
    ])
    const [todo] = await Todo.all()
    assert.equal(todo.priority, 'low')
  })

  test('done tasks look done: struck through, and a done high-priority task does not stand out', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Pay electricity bill', priority: 'high', done: true })
    const page = await visit('/')
    const bill = row(page, 'Pay electricity bill')

    const title = bill.locator('.todo__title')
    assert.equal(
      await title.evaluate((element) => getComputedStyle(element).textDecorationLine),
      'line-through'
    )
    assert.isNull(await bill.getAttribute('data-stands-out'))
    await page.assertChecked(bill.getByRole('checkbox', { name: 'Done' }))
  })
})

test.group('Move tasks easily', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Move by dragging: "Buy milk" dragged onto "Home" in the sidebar is in "Home", with its title, priority and done state unchanged', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const [errands, home] = await Project.createMany([{ title: 'Errands' }, { title: 'Home' }])
    await Todo.create({ title: 'Buy milk', priority: 'high', done: true, projectId: errands.id })
    const page = await visit(`/projects/${errands.id}`)

    await row(page, 'Buy milk').dragTo(
      sidebar(page)
        .locator('li')
        .filter({ has: page.getByRole('link', { name: 'Home', exact: true }) })
    )

    await page.getByRole('status').getByText('Moved "Buy milk" to Home', { exact: true }).waitFor()
    const [todo] = await Todo.all()
    assert.deepEqual(
      { title: todo.title, priority: todo.priority, done: todo.done, projectId: todo.projectId },
      { title: 'Buy milk', priority: 'high', done: true, projectId: home.id }
    )
    await page.getByText('No todos here yet.', { exact: true }).waitFor()
  })

  test('dragging onto My tasks takes a task out of its project', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    await Todo.create({ title: 'Buy milk', projectId: errands.id })
    const page = await visit('/all')

    await row(page, 'Buy milk').dragTo(
      sidebar(page)
        .locator('li')
        .filter({ has: page.getByRole('link', { name: 'My tasks', exact: true }) })
    )

    await page
      .getByRole('status')
      .getByText('Moved "Buy milk" to My tasks', { exact: true })
      .waitFor()
    const [todo] = await Todo.all()
    assert.isNull(todo.projectId)
    assert.equal(await row(page, 'Buy milk').locator('[data-where]').textContent(), 'My tasks')
  })

  test('the keyboard route: Move to in the actions menu moves a task, and focus goes to the next task, never to nothing', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.createMany([{ title: 'Buy milk' }, { title: 'Walk the dog' }])
    const page = await visit('/')

    const walkActions = row(page, 'Walk the dog').getByRole('button', { name: 'Task actions' })
    await walkActions.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('menuitem', { name: 'Home', exact: true }).focus()
    await page.keyboard.press('Enter')

    await page
      .getByRole('status')
      .getByText('Moved "Walk the dog" to Home', { exact: true })
      .waitFor()
    await focusSettlesOn(
      row(page, 'Buy milk').getByRole('button', { name: 'Task actions' }),
      assert
    )
    const walk = await Todo.findByOrFail('title', 'Walk the dog')
    assert.equal(walk.projectId, home.id)

    // The last task moved out: focus goes to "New todo title".
    await chooseTaskAction(row(page, 'Buy milk'), 'Home')
    await page.getByText('No todos yet.', { exact: true }).waitFor()
    await focusSettlesOn(page.getByRole('textbox', { name: 'New todo title', exact: true }), assert)
  })

  test('Move several: "Buy milk" and "Renew passport" selected and moved to My tasks both have no project; focus is in "New todo title"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    await Todo.createMany([
      { title: 'Buy milk', projectId: errands.id },
      { title: 'Renew passport', projectId: errands.id },
      { title: 'Buy stamps', projectId: errands.id },
    ])
    const page = await visit(`/projects/${errands.id}`)

    for (const title of ['Buy milk', 'Renew passport']) {
      await row(page, title).hover()
      await row(page, title).getByRole('checkbox', { name: 'Select' }).check()
    }
    await page.getByText('2 selected', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Move selected to', exact: true }).click()
    await page.getByRole('menuitem', { name: 'My tasks', exact: true }).click()

    await page.getByRole('status').getByText('Moved 2 tasks to My tasks', { exact: true }).waitFor()
    const stored = await Todo.query().orderBy('id')
    assert.deepEqual(
      stored.map(({ title, projectId }) => ({ title, projectId })),
      [
        { title: 'Buy milk', projectId: null },
        { title: 'Renew passport', projectId: null },
        { title: 'Buy stamps', projectId: errands.id },
      ]
    )
    assert.deepEqual(await titles(page), ['Buy stamps'])
    await page.assertNotExists(page.getByText('selected', { exact: false }))
    await focusSettlesOn(page.getByRole('textbox', { name: 'New todo title', exact: true }), assert)
  })
})

test.group('A calm task row', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Select several: after I hover a task and tick its selection box, selection boxes show on every row until I clear the selection; otherwise only the done check shows', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.createMany([{ title: 'Buy milk' }, { title: 'Walk the dog' }, { title: 'Call Sam' }])
    const page = await visit('/')
    await page.getByRole('textbox', { name: 'New todo title' }).focus()
    const boxes = () =>
      ['Call Sam', 'Walk the dog', 'Buy milk'].map((title) =>
        row(page, title).getByRole('checkbox', { name: 'Select' })
      )
    const shown = async () => Promise.all(boxes().map(opacityOf))

    // Nothing hovered: each row shows only its round done check.
    assert.deepEqual(await shown(), [0, 0, 0])
    for (const title of ['Call Sam', 'Walk the dog', 'Buy milk']) {
      const done = row(page, title).getByRole('checkbox', { name: 'Done' })
      assert.equal(await opacityOf(done), 1)
      const round = await done.evaluate((element) => {
        const radius = Number.parseFloat(getComputedStyle(element).borderRadius)
        return radius >= element.getBoundingClientRect().width / 2
      })
      assert.isTrue(round, `the done check of "${title}" is round`)
    }

    // Hovering a row shows its selection box.
    await row(page, 'Walk the dog').hover()
    await opacityBecomes(boxes()[1], 1)
    assert.deepEqual(await shown(), [0, 1, 0])

    // Once one is ticked, every row shows its box, hovered or not.
    await boxes()[1].check()
    await page.getByText('1 selected', { exact: true }).waitFor()
    await page.getByRole('heading', { name: 'My tasks' }).hover()
    await opacityBecomes(boxes()[0], 1)
    await opacityBecomes(boxes()[2], 1)
    assert.deepEqual(await shown(), [1, 1, 1])

    // Clearing hides them again.
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await page.getByRole('heading', { name: 'My tasks' }).hover()
    for (const selectBox of boxes()) await opacityBecomes(selectBox, 0)
    assert.deepEqual(await shown(), [0, 0, 0])
  })

  test('a selection box shows when its row has keyboard focus', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk' })
    const page = await visit('/')
    const selectBox = row(page, 'Buy milk').getByRole('checkbox', { name: 'Select' })

    await row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).focus()

    await opacityBecomes(selectBox, 1)
    assert.equal(await opacityOf(selectBox), 1)
  })
})

test.group('Task actions in one place', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Use the actions menu: choosing Delete on "Buy milk" deletes it; focus goes to the next task\'s actions', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.createMany([{ title: 'Walk the dog' }, { title: 'Buy milk' }])
    const page = await visit('/')

    await row(page, 'Buy milk').getByRole('button', { name: 'Task actions', exact: true }).click()
    const items = await page.getByRole('menu').getByRole('menuitem').allTextContents()
    const levels = await page.getByRole('menu').getByRole('menuitemradio').allTextContents()
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()

    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    assert.deepEqual(items, ['Rename', 'Delete'])
    assert.deepEqual(levels, ['Low', 'Normal', 'High'])
    assert.deepEqual(await titles(page), ['Walk the dog'])
    const left = await Todo.all()
    assert.deepEqual(
      left.map(({ title }) => title),
      ['Walk the dog']
    )
    await focusSettlesOn(
      row(page, 'Walk the dog').getByRole('button', { name: 'Task actions' }),
      assert
    )
  })

  test('the actions menu renames and sets the priority; double-clicking the title still renames', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk' })
    const page = await visit('/')

    await chooseTaskAction(row(page, 'Buy milk'), 'Rename')
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await focusSettlesOn(
      row(page, 'Buy oat milk').getByRole('button', { name: 'Task actions' }),
      assert
    )

    await row(page, 'Buy oat milk').getByRole('button', { name: 'Task actions' }).click()
    await page.getByRole('menuitemradio', { name: 'High', exact: true }).click()
    await row(page, 'Buy oat milk').getByRole('button', { name: 'Priority: High' }).waitFor()

    await row(page, 'Buy oat milk').getByText('Buy oat milk', { exact: true }).dblclick()
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy soy milk')
    await page.keyboard.press('Enter')
    await row(page, 'Buy soy milk').waitFor()

    const [todo] = await Todo.all()
    assert.deepEqual(
      { title: todo.title, priority: todo.priority },
      { title: 'Buy soy milk', priority: 'high' }
    )
  })
})

test.group('Works on a phone', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Phone width: at 390 pixels a menu button opens the sidebar, and every view and action is reachable', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const me = await makePerson()
    const home = await Project.create({ title: 'Home' })
    await db
      .table('project_stars')
      .insert({ user_id: me.id, project_id: home.id, created_at: new Date() })
    await Todo.create({ title: 'Buy milk' })
    await browserContext.loginAs(me)
    const page = await visit('/')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()

    // The sidebar is folded away; the tabs stay reachable in the body.
    await page.assertNotExists(
      page.getByRole('navigation', { name: 'Sidebar' }).filter({ visible: true })
    )
    await tabs(page).getByRole('link', { name: 'Home', exact: true }).waitFor({ state: 'visible' })

    const views: string[] = []
    for (const name of ['All tasks', 'Projects', 'Home', 'My tasks']) {
      await page.getByRole('button', { name: 'Open menu', exact: true }).click()
      await page.getByRole('dialog').getByRole('link', { name, exact: true }).click()
      await page.getByRole('heading', { name, level: 1 }).waitFor()
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      views.push(name)
    }
    assert.deepEqual(views, ['All tasks', 'Projects', 'Home', 'My tasks'])

    // Every action on a task is reachable.
    const milk = row(page, 'Buy milk')
    await milk.getByRole('button', { name: 'Priority: Normal' }).click()
    await milk.getByRole('button', { name: 'Priority: High' }).waitFor()
    await chooseTaskAction(milk, 'Home')
    await page.getByText('No todos yet.', { exact: true }).waitFor()
    const [todo] = await Todo.all()
    assert.deepEqual(
      { priority: todo.priority, projectId: todo.projectId },
      { priority: 'high', projectId: home.id }
    )

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    assert.equal(overflow, 0)
  })
})

test.group('Account menu and theme', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Switch to dark: from my account menu the app turns dark at once, and stays dark when I reload or come back later', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson('sam.jones@example.com'))
    const page = await visit('/')
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme)
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    assert.equal(await theme(), 'light')
    const light = await background()

    const avatar = page.getByRole('banner').getByRole('button', { name: 'Account menu' })
    assert.equal(await avatar.textContent(), 'SJ')
    const menu = await openAccountMenu(page)
    await menu.getByText('sam.jones@example.com', { exact: true }).waitFor()
    await page.getByRole('menuitem', { name: 'Switch to dark theme', exact: true }).click()

    assert.equal(await theme(), 'dark')
    assert.notEqual(await background(), light)

    // Reloading: the server writes the theme into the page, so it is dark
    // before any script runs (no flash of light).
    const response = await page.reload()
    const html = await response!.text()
    assert.match(html.slice(0, 200), /<html lang="en" data-theme="dark">/)
    assert.equal(await theme(), 'dark')

    // Coming back later on this browser.
    const later = await browserContext.newPage()
    await later.goto(page.url())
    assert.equal(await later.evaluate(() => document.documentElement.dataset.theme), 'dark')

    // And back to light.
    await openAccountMenu(page)
    await page.getByRole('menuitem', { name: 'Switch to light theme', exact: true }).click()
    assert.equal(await theme(), 'light')
  })

  test('the theme starts light', async ({ visit, browserContext, assert }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    await page.getByRole('heading', { name: 'My tasks', level: 1 }).waitFor()

    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light')
    await openAccountMenu(page)
    await page.getByRole('menuitem', { name: 'Switch to dark theme', exact: true }).waitFor()
  })
})

test.group('View by project', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('One project\'s open work: choosing "Errands" and "Open" shows only open todos in "Errands", with counts for "Errands"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const [errands, home] = await Project.createMany([{ title: 'Errands' }, { title: 'Home' }])
    await Todo.createMany([
      { title: 'Buy stamps', done: true, projectId: errands.id },
      { title: 'Buy milk', projectId: errands.id },
      { title: 'Water plants', projectId: home.id },
      { title: 'Call Sam' },
    ])
    const page = await visit('/')

    await sidebar(page).getByRole('link', { name: 'Errands', exact: true }).click()
    await page.getByRole('link', { name: 'Open 1', exact: true }).click()

    await page.waitForURL(
      (url) => url.pathname === `/projects/${errands.id}` && url.search === '?filter=open'
    )
    assert.deepEqual(await titles(page), ['Buy milk'])
    const filters = page.getByRole('navigation', { name: 'Filter todos' }).getByRole('link')
    assert.deepEqual(await filters.allTextContents(), ['All 2', 'Open 1', 'Done 1'])
  })
})
