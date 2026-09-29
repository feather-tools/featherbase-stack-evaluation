import Todo from '#models/todo'
import { test } from '@japa/runner'
import type { Page } from 'playwright'
import testUtils from '@adonisjs/core/services/test_utils'
import { makePerson } from '#tests/support/people'

/**
 * Change 04, reliable editing, in the browser, by role and accessible name.
 * Two people are two browser contexts. Lost or failed requests are made by
 * intercepting them. Every test runs inside a transaction that is rolled
 * back afterwards.
 */

function row(page: Page, title: string) {
  return page
    .getByRole('list', { name: 'Todos' })
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

async function titles(page: Page) {
  return page.getByRole('list', { name: 'Todos' }).locator('.todo__title').allTextContents()
}

function isChange(method: string, url: string) {
  return (request: { method(): string; url(): string }) =>
    request.method() === method && new URL(request.url()).pathname.startsWith(url)
}

test.group('Competing edits are caught', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("Someone saved first: my save is refused, I see Sam's title next to mine, and I can save mine anyway", async ({
    visit,
    browser,
    browserContext,
    assert,
  }) => {
    await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson('me@example.com'))
    const mine = await visit('/')
    const samContext = await browser.newContext()
    await samContext.loginAs(await makePerson('sam@example.com'))
    const theirs = await samContext.newPage()
    await theirs.goto(mine.url())

    await row(mine, 'Buy milk').getByRole('button', { name: 'Rename', exact: true }).click()
    await mine.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy soy milk')

    await row(theirs, 'Buy milk').getByRole('button', { name: 'Rename', exact: true }).click()
    await theirs.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
    await theirs.getByRole('button', { name: 'Save', exact: true }).click()
    await row(theirs, 'Buy oat milk').waitFor()

    await mine.getByRole('button', { name: 'Save', exact: true }).click()

    const field = mine.getByRole('textbox', { name: 'Todo title', exact: true })
    const alert = mine.getByRole('alert')
    await alert
      .getByText('Someone else renamed this todo while you were editing.', { exact: false })
      .waitFor()
    assert.equal(await alert.locator('q').textContent(), 'Buy oat milk')
    assert.equal(await field.inputValue(), 'Buy soy milk')
    assert.equal(await Todo.firstOrFail().then((result) => result.title), 'Buy oat milk')

    await mine.getByRole('button', { name: 'Save mine anyway', exact: true }).click()

    await row(mine, 'Buy soy milk').waitFor()
    assert.equal(await Todo.firstOrFail().then((result) => result.title), 'Buy soy milk')
    await samContext.close()
  })

  test('Someone saved first: when they only marked it done, my rename is saved without asking', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson('me@example.com'))
    const sam = await makePerson('sam@example.com')
    const page = await visit('/')

    await row(page, 'Buy milk').getByRole('button', { name: 'Rename', exact: true }).click()
    await Todo.change(todo.id, { done: true }, { userId: sam.id })
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy soy milk')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await row(page, 'Buy soy milk').waitFor()
    const saved = await Todo.firstOrFail()
    assert.deepEqual(
      { title: saved.title, done: saved.done },
      { title: 'Buy soy milk', done: true }
    )
  })

  test("Someone deleted it: I'm told it no longer exists, my text is kept, and it isn't recreated", async ({
    visit,
    browserContext,
    assert,
  }) => {
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson('me@example.com'))
    const page = await visit('/')

    await row(page, 'Buy milk').getByRole('button', { name: 'Rename', exact: true }).click()
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy soy milk')
    await todo.delete()
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await page
      .getByRole('alert')
      .getByText("This todo was deleted by someone else, so it can't be saved.", { exact: true })
      .waitFor()
    assert.equal(
      await page.getByRole('textbox', { name: 'Todo title', exact: true }).inputValue(),
      'Buy soy milk'
    )
    assert.lengthOf(await Todo.all(), 0)

    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByText('No todos yet.', { exact: true }).waitFor()
    assert.lengthOf(await Todo.all(), 0)
  })
})

test.group('Failed saves can be retried', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test("The server can't be reached: I'm told it wasn't saved, my text is still there, and Retry saves it", async ({
    visit,
    browserContext,
    assert,
  }) => {
    await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    await page.route('**/api/todos/*', (route) =>
      isChange('PATCH', '/api/todos/')(route.request())
        ? route.abort('internetdisconnected')
        : route.continue()
    )

    await row(page, 'Buy milk').getByRole('button', { name: 'Rename', exact: true }).click()
    const field = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await field.fill('Buy bread')
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    await page
      .getByRole('alert')
      .getByText("Couldn't reach the server, so this wasn't saved.", { exact: true })
      .waitFor()
    assert.equal(await field.inputValue(), 'Buy bread')
    assert.equal(await Todo.firstOrFail().then((result) => result.title), 'Buy milk')

    await page.unroute('**/api/todos/*')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()

    await row(page, 'Buy bread').waitFor()
    assert.deepEqual(await titles(page), ['Buy bread'])
  })

  test('The database goes away and returns: my add is refused with a message, and Retry saves it once it is back', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    /**
     * The server's answer while its database is unavailable (the outage
     * itself is tested against a real database in outage.spec.ts).
     */
    await page.route('**/api/todos', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              errors: [
                {
                  message:
                    'The database is unavailable, so nothing was saved. Try again in a moment.',
                  code: 'E_DATABASE_UNAVAILABLE',
                },
              ],
            }),
          })
        : route.continue()
    )
    const field = page.getByRole('textbox', { name: 'New todo title', exact: true })
    await field.fill('Buy milk')
    await page.getByRole('button', { name: 'Add', exact: true }).click()

    await page
      .getByRole('alert')
      .getByText('The database is unavailable, so nothing was saved. Try again in a moment.', {
        exact: true,
      })
      .waitFor()
    assert.equal(await field.inputValue(), 'Buy milk')

    await page.unroute('**/api/todos')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()

    await row(page, 'Buy milk').waitFor()
    assert.lengthOf(await Todo.all(), 1)
  })
})

test.group('No duplicates from lost replies', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('The reply is lost: "Buy milk" is saved but the reply never arrives, I retry, and there is exactly one "Buy milk"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    /**
     * The add reaches the server and is saved; its reply is thrown away.
     */
    await page.route('**/api/todos', async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await route.abort('connectionreset')
    })

    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill('Buy milk')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page
      .getByRole('alert')
      .getByText("Couldn't reach the server, so this wasn't saved.", { exact: true })
      .waitFor()
    assert.lengthOf(await Todo.all(), 1)

    await page.unroute('**/api/todos')
    await page.getByRole('button', { name: 'Retry', exact: true }).click()

    await row(page, 'Buy milk').waitFor()
    assert.deepEqual(await titles(page), ['Buy milk'])
    assert.lengthOf(await Todo.all(), 1)
  })
})
