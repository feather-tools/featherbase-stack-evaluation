import { test } from '@japa/runner'
import type { Page } from 'playwright'
import Todo from '#models/todo'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import type User from '#models/user'
import { makePerson } from '#tests/support/people'
import { chooseTaskAction } from '#tests/support/task_row'

/**
 * The Todos page, driven the way a screen reader finds it: by role and
 * accessible name (HARNESS.md). Every test runs inside a transaction that is
 * rolled back afterwards; the server runs in the test process, so the
 * browser's requests share that transaction.
 */

function list(page: Page) {
  return page.getByRole('list', { name: 'Todos' })
}

function item(page: Page, title: string) {
  return list(page)
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

/**
 * Titles in list order, once the list shows exactly `expected`.
 */
async function assertTitles(page: Page, expected: string[]) {
  const titles = list(page).getByRole('listitem').locator('.todo__title')
  await page.waitForFunction(
    `document.querySelectorAll('[aria-label="Todos"] li').length === ${expected.length}`
  )
  await page.assertElementsText(titles, expected)
}

async function add(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(title)
  await page.getByRole('button', { name: 'Add' }).click()
  await item(page, title.trim()).first().waitFor()
}

async function toggleDone(page: Page, title: string, done: boolean) {
  const checkbox = item(page, title).getByRole('checkbox', { name: 'Done' })
  if (done) await checkbox.check()
  else await checkbox.uncheck()
}

/**
 * A filter link, found by its full accessible name (e.g. "Open 3").
 */
function filterLink(page: Page, label: string, count: number) {
  return page.getByRole('link', { name: `${label} ${count}`, exact: true })
}

let me: User

test.group('Todos page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('Add: "Buy milk" appears at the top of my list', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Walk the dog')
    await add(page, 'Buy milk')

    await assertTitles(page, ['Buy milk', 'Walk the dog'])
  })

  test('Add a todo: pressing Enter in the title field adds it', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    const input = page.getByRole('textbox', { name: 'New todo title', exact: true })

    await input.fill('Buy milk')
    await input.press('Enter')

    await assertTitles(page, ['Buy milk'])
    await page.assertInputValue(input, '')
  })

  test("Add is unavailable while blank: I can't choose Add until I type a title", async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    const input = page.getByRole('textbox', { name: 'New todo title', exact: true })
    const addButton = page.getByRole('button', { name: 'Add', exact: true })

    await page.assertDisabled(addButton)

    await input.fill('   ')
    await page.assertDisabled(addButton)
    await input.press('Enter')
    await filterLink(page, 'All', 0).waitFor()
    await page.assertNotExists(list(page))

    await input.fill('Buy milk')
    await page.assertNotDisabled(addButton)
  })

  test('Add a todo: the list is shared, so changes made elsewhere appear when I reload', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    /** Someone else adds a todo, straight through the server's model. */
    await Todo.create({ title: 'Walk the dog', done: false })
    await assertTitles(page, ['Buy milk'])

    await page.reload()

    await assertTitles(page, ['Walk the dog', 'Buy milk'])
  })

  test('Rename with the button: the list shows "Buy bread" instead', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await chooseTaskAction(item(page, 'Buy milk'), 'Rename')
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
    await page.getByRole('button', { name: 'Save' }).click()

    await assertTitles(page, ['Buy bread'])
  })

  test('Rename by double-clicking: the list shows "Buy bread" instead', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await item(page, 'Buy milk').getByText('Buy milk', { exact: true }).dblclick()
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await page.assertInputValue(editor, 'Buy milk')
    await editor.fill('Buy bread')
    await page.getByRole('button', { name: 'Save' }).click()

    await assertTitles(page, ['Buy bread'])
  })

  test('Blank title: renaming to only spaces keeps the old title; Save is unavailable', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await chooseTaskAction(item(page, 'Buy milk'), 'Rename')
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await editor.fill('   ')

    await page.assertDisabled(save)
    await editor.press('Enter')
    await page.assertVisible(editor)
    await page.assertInputValue(editor, '   ')

    await editor.fill('Buy bread')
    await page.assertNotDisabled(save)
    await editor.fill('   ')

    await page.getByRole('button', { name: 'Cancel' }).click()
    await assertTitles(page, ['Buy milk'])

    await page.reload()
    await assertTitles(page, ['Buy milk'])
  })

  test('Cancel a rename: pressing Escape leaves "Buy milk"', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await chooseTaskAction(item(page, 'Buy milk'), 'Rename')
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await editor.fill('Buy bread')
    await editor.press('Escape')

    await page.assertNotExists(editor)
    await assertTitles(page, ['Buy milk'])
  })

  test('Cancel a rename: choosing Cancel leaves "Buy milk"', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await chooseTaskAction(item(page, 'Buy milk'), 'Rename')
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
    await page.getByRole('button', { name: 'Cancel' }).click()

    await assertTitles(page, ['Buy milk'])
    await page.reload()
    await assertTitles(page, ['Buy milk'])
  })

  test('Rename a todo: pressing Enter saves the new title', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await chooseTaskAction(item(page, 'Buy milk'), 'Rename')
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await editor.fill('Buy bread')
    await editor.press('Enter')

    await assertTitles(page, ['Buy bread'])
  })

  test('Delete: "Buy bread" is gone from the list', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')

    await chooseTaskAction(item(page, 'Buy bread'), 'Delete')

    await assertTitles(page, ['Buy milk'])
  })

  test('Toggle done: "Buy milk" shows as done, and I can mark it not done again', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    const checkbox = item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' })

    await checkbox.check()
    await filterLink(page, 'Done', 1).waitFor()
    await page.assertChecked(checkbox)

    await checkbox.uncheck()
    await filterLink(page, 'Done', 0).waitFor()
    await page.assertNotChecked(checkbox)
  })

  test("Order stays put: renaming or marking done a todo lower in the list doesn't move it", async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'First')
    await add(page, 'Second')
    await add(page, 'Third')

    await chooseTaskAction(item(page, 'First'), 'Rename')
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('First, renamed')
    await page.getByRole('button', { name: 'Save' }).click()
    await item(page, 'First, renamed').waitFor()
    await toggleDone(page, 'Second', true)
    await filterLink(page, 'Done', 1).waitFor()

    await assertTitles(page, ['Third', 'Second', 'First, renamed'])
  })

  test('Filter: choosing "Done" shows only the todos I\'ve marked done', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).waitFor()

    await filterLink(page, 'Done', 1).click()

    await page.assertQueryString({ filter: 'done' })
    await assertTitles(page, ['Buy milk'])
  })

  test('Filter: choosing "Open" shows only the todos not marked done', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).click()
    await assertTitles(page, ['Buy milk'])

    await filterLink(page, 'Open', 1).click()

    await page.assertQueryString({ filter: 'open' })
    await assertTitles(page, ['Buy bread'])
  })

  test('Filter: choosing "All" shows every todo again', async ({ visit, browserContext }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).click()
    await assertTitles(page, ['Buy milk'])

    await filterLink(page, 'All', 2).click()

    await page.assertPath('/')
    await assertTitles(page, ['Buy bread', 'Buy milk'])
  })

  test('No todos yet: an empty list says there are no todos yet', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')

    await page.getByText('No todos yet.').waitFor()
    await page.assertNotExists(list(page))
  })

  test('Show an empty list clearly: choosing "Open" when every todo is done shows a message', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Open', 0).waitFor()

    await filterLink(page, 'Open', 0).click()

    await page.getByText('No open todos.').waitFor()
    await page.assertNotExists(list(page))
  })

  test('every control has its plain accessible name (ENGINEERING.md, UI; Rename and Delete in the actions menu since change 06)', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await page.assertExists(page.getByRole('textbox', { name: 'New todo title', exact: true }))
    await page.assertExists(page.getByRole('button', { name: 'Add', exact: true }))
    await page.assertExists(filterLink(page, 'All', 1))
    await page.assertExists(filterLink(page, 'Open', 1))
    await page.assertExists(filterLink(page, 'Done', 0))
    const row = item(page, 'Buy milk')
    await page.assertExists(row.getByRole('checkbox', { name: 'Done', exact: true }))
    // Change 06: Rename and Delete are in the task's actions menu.
    await page.assertExists(row.getByRole('button', { name: 'Task actions', exact: true }))
    await row.getByRole('button', { name: 'Task actions', exact: true }).click()
    await page.assertExists(page.getByRole('menuitem', { name: 'Rename', exact: true }))
    await page.assertExists(page.getByRole('menuitem', { name: 'Delete', exact: true }))

    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
    await page.assertExists(page.getByRole('textbox', { name: 'Todo title', exact: true }))
    await page.assertExists(page.getByRole('button', { name: 'Save', exact: true }))
    await page.assertExists(page.getByRole('button', { name: 'Cancel', exact: true }))
  })

  test('Loading or failed, not empty: a first load that fails shows an error, never "No todos yet"', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    /**
     * A genuine database failure: the table is renamed inside this test's
     * transaction (rolled back afterwards), so loading the list fails.
     */
    await db.rawQuery('ALTER TABLE todos RENAME TO todos_hidden_for_this_test')

    const page = await visit('/')

    await page.getByText('Something broke.').waitFor()
    await page.assertNotExists(page.getByText('No todos yet.'))
  })

  test('Loading or failed, not empty: while the list loads it says so, not an empty message', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/?filter=done')
    await page.getByText('No done todos.').waitFor()

    /** Hold back the page's list requests (Inertia visits) for a moment. */
    await page.route('**/*', async (route) => {
      if (route.request().headers()['x-inertia']) await new Promise((r) => setTimeout(r, 1500))
      await route.continue()
    })
    await filterLink(page, 'All', 1).click()

    await page.getByRole('status').getByText('Loading…').waitFor()
    await page.assertNotExists(page.getByText('No done todos.'))
    await page.assertNotExists(page.getByText('No todos yet.'))
    await assertTitles(page, ['Buy milk'])
  })

  test("Loading or failed, not empty: a list that can't be loaded says so, not an empty message", async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')
    await assertTitles(page, ['Buy milk'])

    /** The server can't be reached for the page's list requests. */
    await page.route('**/*', (route) =>
      route.request().headers()['x-inertia']
        ? route.abort('internetdisconnected')
        : route.continue()
    )
    await filterLink(page, 'Done', 0).click()

    await page.getByRole('alert').getByText("Couldn't load the list.", { exact: false }).waitFor()
    await page.assertNotExists(page.getByText('No done todos.'))
    await page.assertNotExists(page.getByText('No todos yet.'))
  })

  test('Nothing done yet: choosing "Done" with no done todos shows a message', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')

    await filterLink(page, 'Done', 0).click()

    await page.getByText('No done todos.').waitFor()
    await page.assertNotExists(list(page))
  })

  test('Counts follow my changes: it leaves the Done view, Done shows 1 and Open shows 4', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    for (const title of ['A', 'B', 'C', 'D', 'E']) await add(page, title)
    await toggleDone(page, 'A', true)
    await filterLink(page, 'Done', 1).waitFor()
    await toggleDone(page, 'B', true)
    await filterLink(page, 'Done', 2).waitFor()

    await filterLink(page, 'Done', 2).click()
    await filterLink(page, 'Open', 3).waitFor()
    await assertTitles(page, ['B', 'A'])

    await toggleDone(page, 'A', false)

    await assertTitles(page, ['B'])
    await filterLink(page, 'Done', 1).waitFor()
    await filterLink(page, 'Open', 4).waitFor()
    await filterLink(page, 'All', 5).waitFor()
  })

  test('Come back later: after a reload my list is exactly as I left it', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Walk the dog')
    await add(page, 'Call mum')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).waitFor()
    await chooseTaskAction(item(page, 'Walk the dog'), 'Rename')
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Walk the cat')
    await page.getByRole('button', { name: 'Save' }).click()
    await item(page, 'Walk the cat').waitFor()
    await chooseTaskAction(item(page, 'Call mum'), 'Delete')
    await filterLink(page, 'All', 2).waitFor()

    await page.reload()

    await assertTitles(page, ['Walk the cat', 'Buy milk'])
    await page.assertChecked(item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }))
    await page.assertNotChecked(item(page, 'Walk the cat').getByRole('checkbox', { name: 'Done' }))
  })
})

test.group('One add, one todo', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.setup(async () => {
    me = await makePerson()
  })

  test('One add, one todo: pressing Enter twice quickly adds exactly one "Buy milk"', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    const field = page.getByRole('textbox', { name: 'New todo title', exact: true })
    await field.fill('Buy milk')

    await field.press('Enter')
    await field.press('Enter')

    await filterLink(page, 'All', 1).waitFor()
    await assertTitles(page, ['Buy milk'])
    await page.waitForTimeout(300)
    await assertTitles(page, ['Buy milk'])
  })

  test('One add, one todo: choosing Add twice quickly adds exactly one "Buy milk"', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(me)
    const page = await visit('/')
    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill('Buy milk')

    await page.getByRole('button', { name: 'Add', exact: true }).dblclick()

    await filterLink(page, 'All', 1).waitFor()
    await assertTitles(page, ['Buy milk'])
    await page.waitForTimeout(300)
    await assertTitles(page, ['Buy milk'])
  })
})
