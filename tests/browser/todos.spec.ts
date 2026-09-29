import { test } from '@japa/runner'
import type { Page } from 'playwright'
import testUtils from '@adonisjs/core/services/test_utils'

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

test.group('Todos page', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('add: "Buy milk" appears at the top of my list', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Walk the dog')
    await add(page, 'Buy milk')

    await assertTitles(page, ['Buy milk', 'Walk the dog'])
  })

  test('add with Enter in the title field', async ({ visit }) => {
    const page = await visit('/')
    const input = page.getByRole('textbox', { name: 'New todo title', exact: true })

    await input.fill('Buy milk')
    await input.press('Enter')

    await assertTitles(page, ['Buy milk'])
    await page.assertInputValue(input, '')
  })

  test('blank title: nothing is added', async ({ visit }) => {
    const page = await visit('/')
    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill('   ')
    await page.getByRole('button', { name: 'Add' }).click()

    await page.getByText("Title can't be blank").waitFor()
    await page.assertNotExists(list(page))
    await filterLink(page, 'All', 0).waitFor()
  })

  test('rename with the button: "Buy milk" to "Buy bread"', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')

    await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
    await page.getByRole('button', { name: 'Save' }).click()

    await assertTitles(page, ['Buy bread'])
  })

  test('rename by double-clicking: "Buy milk" to "Buy bread"', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')

    await item(page, 'Buy milk').getByText('Buy milk', { exact: true }).dblclick()
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await page.assertInputValue(editor, 'Buy milk')
    await editor.fill('Buy bread')
    await page.getByRole('button', { name: 'Save' }).click()

    await assertTitles(page, ['Buy bread'])
  })

  test('blank rename keeps the editor open and the old title saved', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')

    await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await editor.fill('   ')
    await editor.press('Enter')

    await page.getByText("Title can't be blank").waitFor()
    await page.assertVisible(editor)

    await page.getByRole('button', { name: 'Cancel' }).click()
    await assertTitles(page, ['Buy milk'])

    await page.reload()
    await assertTitles(page, ['Buy milk'])
  })

  test('cancel a rename with Escape', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')

    await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
    const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await editor.fill('Buy bread')
    await editor.press('Escape')

    await page.assertNotExists(editor)
    await assertTitles(page, ['Buy milk'])
  })

  test('delete "Buy bread"', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')

    await item(page, 'Buy bread').getByRole('button', { name: 'Delete' }).click()

    await assertTitles(page, ['Buy milk'])
  })

  test('mark "Buy milk" done, and not done again', async ({ visit }) => {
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

  test('order stays put when I rename or mark done a todo lower in the list', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'First')
    await add(page, 'Second')
    await add(page, 'Third')

    await item(page, 'First').getByRole('button', { name: 'Rename' }).click()
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('First, renamed')
    await page.getByRole('button', { name: 'Save' }).click()
    await item(page, 'First, renamed').waitFor()
    await toggleDone(page, 'Second', true)
    await filterLink(page, 'Done', 1).waitFor()

    await assertTitles(page, ['Third', 'Second', 'First, renamed'])
  })

  test('filter: choosing "Done" shows only the todos marked done', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Buy bread')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).waitFor()

    await filterLink(page, 'Done', 1).click()

    await page.assertQueryString({ filter: 'done' })
    await assertTitles(page, ['Buy milk'])
  })

  test('counts follow my changes', async ({ visit }) => {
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

  test('come back later: the list is exactly as I left it after a reload', async ({ visit }) => {
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Walk the dog')
    await add(page, 'Call mum')
    await toggleDone(page, 'Buy milk', true)
    await filterLink(page, 'Done', 1).waitFor()
    await item(page, 'Walk the dog').getByRole('button', { name: 'Rename' }).click()
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Walk the cat')
    await page.getByRole('button', { name: 'Save' }).click()
    await item(page, 'Walk the cat').waitFor()
    await item(page, 'Call mum').getByRole('button', { name: 'Delete' }).click()
    await filterLink(page, 'All', 2).waitFor()

    await page.reload()

    await assertTitles(page, ['Walk the cat', 'Buy milk'])
    await page.assertChecked(item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }))
    await page.assertNotChecked(item(page, 'Walk the cat').getByRole('checkbox', { name: 'Done' }))
  })
})
