import { test } from '@japa/runner'
import type { Page } from 'playwright'
import testUtils from '@adonisjs/core/services/test_utils'
import { makePerson } from '#tests/support/people'

/**
 * Change 03, priority, in the browser, by role and accessible name. Every
 * test runs inside a transaction that is rolled back afterwards.
 */

function row(page: Page, title: string) {
  return page
    .getByRole('list', { name: 'Todos' })
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

async function add(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(title)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await row(page, title).waitFor()
}

async function titles(page: Page) {
  return page.getByRole('list', { name: 'Todos' }).locator('.todo__title').allTextContents()
}

test.group('Set a priority', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Make it urgent: "Buy milk" shows as high, keeping its title, done state and place in the list', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    await add(page, 'Buy milk')
    await add(page, 'Walk the dog')
    await row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).check()
    await page.getByRole('link', { name: 'Done 1', exact: true }).waitFor()

    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PATCH' && response.status() === 200
    )
    await row(page, 'Buy milk').getByRole('combobox', { name: 'Priority' }).selectOption('High')
    await saved
    await page.reload()

    const milk = row(page, 'Buy milk')
    assert.equal(await milk.getByRole('combobox', { name: 'Priority' }).inputValue(), 'high')
    await page.assertChecked(milk.getByRole('checkbox', { name: 'Done' }))
    assert.deepEqual(await titles(page), ['Walk the dog', 'Buy milk'])
    assert.equal(
      await row(page, 'Walk the dog').getByRole('combobox', { name: 'Priority' }).inputValue(),
      'normal'
    )
  })

  test('Add without choosing: "Call Sam" is normal', async ({ visit, browserContext, assert }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')

    await add(page, 'Call Sam')

    assert.equal(
      await row(page, 'Call Sam').getByRole('combobox', { name: 'Priority' }).inputValue(),
      'normal'
    )
  })

  test('adding with "New todo priority" set to Low adds a low todo', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')

    await page.getByRole('combobox', { name: 'New todo priority' }).selectOption('Low')
    await add(page, 'Pay rent')

    assert.equal(
      await row(page, 'Pay rent').getByRole('combobox', { name: 'Priority' }).inputValue(),
      'low'
    )
    assert.equal(
      await page.getByRole('combobox', { name: 'New todo priority' }).inputValue(),
      'normal'
    )
  })
})
