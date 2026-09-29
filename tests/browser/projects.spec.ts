import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import type { Page } from 'playwright'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { makePerson } from '#tests/support/people'

/**
 * Change 04, projects and title rules, in the browser, by role and
 * accessible name. Every test runs inside a transaction that is rolled back
 * afterwards.
 */

function list(page: Page, name = 'Todos') {
  return page.getByRole('list', { name, exact: true })
}

function row(page: Page, title: string, listName = 'Todos') {
  return list(page, listName)
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

async function titles(page: Page) {
  return list(page).locator('.todo__title').allTextContents()
}

function projectsNav(page: Page) {
  return page.getByRole('navigation', { name: 'Projects' })
}

async function add(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(title)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await row(page, title).waitFor()
}

test.group('Projects', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Create a project: "Home" appears in my projects', async ({ visit, browserContext }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')

    await page.getByRole('textbox', { name: 'New project title', exact: true }).fill('Home')
    await page.getByRole('button', { name: 'Create project', exact: true }).click()

    await projectsNav(page).getByRole('link', { name: 'Home 0', exact: true }).waitFor()
  })

  test('Move a todo: "Buy milk" shows under "Errands" with its title, priority and done state unchanged', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Project.create({ title: 'Errands' })
    await Todo.create({ title: 'Buy milk', done: true, priority: 'high', projectId: home.id })
    const page = await visit(`/?project=${home.id}`)
    const milk = row(page, 'Buy milk')

    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.status() === 200
    )
    await milk.getByRole('combobox', { name: 'Project' }).selectOption('Errands')
    await saved
    await page.getByText('No todos here yet.').waitFor()
    await projectsNav(page).getByRole('link', { name: 'Errands 1', exact: true }).click()

    const moved = row(page, 'Buy milk')
    await moved.waitFor()
    assert.deepEqual(await titles(page), ['Buy milk'])
    await page.assertChecked(moved.getByRole('checkbox', { name: 'Done' }))
    assert.equal(await moved.getByRole('combobox', { name: 'Priority' }).inputValue(), 'high')
    assert.equal(
      await moved
        .getByRole('combobox', { name: 'Project' })
        .locator('option:checked')
        .textContent(),
      'Errands'
    )
  })

  test('One project\'s open work: choosing "Errands" and "Open" shows only open todos in "Errands", with counts for "Errands"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    const home = await Project.create({ title: 'Home' })
    await Todo.createMany([
      { title: 'Buy stamps', done: true, projectId: errands.id },
      { title: 'Buy milk', done: false, projectId: errands.id },
      { title: 'Water plants', done: false, projectId: home.id },
      { title: 'Call Sam', done: false },
    ])
    const page = await visit('/')

    await projectsNav(page).getByRole('link', { name: 'Errands 2', exact: true }).click()
    await page.getByRole('link', { name: 'Open 1', exact: true }).click()

    await page.waitForURL((url) => url.search === `?project=${errands.id}&filter=open`)
    assert.deepEqual(await titles(page), ['Buy milk'])
    await page.getByRole('link', { name: 'All 2', exact: true }).waitFor()
    await page.getByRole('link', { name: 'Done 1', exact: true }).waitFor()
    await page.assertExists(
      projectsNav(page)
        .getByRole('link', { name: 'Errands 2', exact: true })
        .and(page.locator('[aria-current="page"]'))
    )
  })

  test('adding a todo while viewing a project puts it in that project', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    const page = await visit(`/?project=${home.id}`)

    await add(page, 'Water plants')

    const [todo] = await Todo.all()
    assert.equal(todo.projectId, home.id)
  })

  test("Delete a busy project: it is not deleted, I'm told it still has todos, and nothing changes", async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const errands = await Project.create({ title: 'Errands' })
    await Todo.create({ title: 'Buy milk', done: false, projectId: errands.id })
    const page = await visit(`/?project=${errands.id}`)

    await page.getByRole('button', { name: 'Delete project', exact: true }).click()

    await page
      .getByRole('alert')
      .getByText('“Errands” still has todos. Move or delete them first.', { exact: true })
      .waitFor()
    await projectsNav(page).getByRole('link', { name: 'Errands 1', exact: true }).waitFor()
    assert.deepEqual(await titles(page), ['Buy milk'])
    assert.lengthOf(await Project.all(), 1)
  })

  test('renaming and deleting an empty project', async ({ visit, browserContext, assert }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    const page = await visit(`/?project=${home.id}`)

    await page.getByRole('button', { name: 'Rename project', exact: true }).click()
    await page.getByRole('textbox', { name: 'Project title', exact: true }).fill('House')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await projectsNav(page).getByRole('link', { name: 'House 0', exact: true }).waitFor()

    await page.getByRole('button', { name: 'Delete project', exact: true }).click()
    await page.waitForURL((url) => url.search === '')
    await page.assertNotExists(projectsNav(page).getByRole('link', { name: 'House 0' }))
    assert.lengthOf(await Project.all(), 0)
  })
})

test.group('Titles follow clear rules', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("A title that's too long: it isn't saved, I'm told why, and my text is still there to fix", async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const field = page.getByRole('textbox', { name: 'New todo title', exact: true })
    const text = 'a'.repeat(201)

    await field.fill(text)
    await page.getByRole('button', { name: 'Add', exact: true }).click()

    await page
      .getByText("Title can't be longer than 200 characters (this one has 201)", { exact: true })
      .waitFor()
    assert.equal(await field.inputValue(), text)
    assert.equal(await field.getAttribute('aria-invalid'), 'true')
    assert.lengthOf(await Todo.all(), 0)
  })

  test('Emoji count as characters: a 200-character title that includes emoji is saved exactly as typed', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const title = `${'a'.repeat(195)}🥛👍🏽👨‍👩‍👧🇮🇳é`

    await add(page, title)

    const [todo] = await Todo.all()
    assert.equal(todo.title, title)
    assert.deepEqual(await titles(page), [title])
  })

  test('existing todos whose titles break the rules are listed to fix, not changed', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const long = 'x'.repeat(250)
    await db.table('todos').insert({
      title: long,
      done: false,
      created_at: new Date(),
      updated_at: new Date(),
    })
    const page = await visit('/')

    const broken = row(page, long, 'Titles to fix')
    await broken
      .getByText("Title can't be longer than 200 characters (this one has 250)", { exact: true })
      .waitFor()

    await broken.getByRole('button', { name: 'Rename', exact: true }).click()
    await list(page, 'Titles to fix')
      .getByRole('textbox', { name: 'Todo title', exact: true })
      .fill('Short again')
    await list(page, 'Titles to fix').getByRole('button', { name: 'Save', exact: true }).click()

    await row(page, 'Short again').waitFor()
    await page.assertNotExists(list(page, 'Titles to fix'))
    const [todo] = await Todo.all()
    assert.equal(todo.title, 'Short again')
  })
})
