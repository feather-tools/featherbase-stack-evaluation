import Todo from '#models/todo'
import { test } from '@japa/runner'
import type { Page } from 'playwright'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { PASSWORD, makePerson } from '#tests/support/people'
import { chooseTaskAction, openAccountMenu, signOut } from '#tests/support/task_row'

/**
 * Change 02 (Users) in the browser, finding controls by role and accessible
 * name. Every test runs inside a transaction that is rolled back afterwards.
 */

function row(page: Page, title: string) {
  return page
    .getByRole('list', { name: 'Todos' })
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) })
}

async function fillAccount(page: Page, email: string, password: string) {
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
}

test.group('Accounts', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Create an account: I am signed in and see the list', async ({ visit, assert }) => {
    const page = await visit('/signup')

    await fillAccount(page, 'sam@example.com', PASSWORD)
    await page.getByRole('button', { name: 'Sign up', exact: true }).click()

    await page.waitForURL((url) => url.pathname === '/')
    await page.getByRole('textbox', { name: 'New todo title', exact: true }).waitFor()
    await page.getByText('No todos yet.', { exact: true }).waitFor()
    // Change 06: the email is shown in the account menu.
    const menu = await openAccountMenu(page)
    await menu.getByText('sam@example.com', { exact: true }).waitFor()
    assert.equal(
      await db
        .from('users')
        .count('* as n')
        .first()
        .then((r) => Number(r.n)),
      1
    )
  })

  test("Email already used: no second account is created, and I'm told the email is taken", async ({
    visit,
    assert,
  }) => {
    await makePerson('sam@example.com')
    const page = await visit('/signup')

    await fillAccount(page, 'sam@example.com', 'another password')
    await page.getByRole('button', { name: 'Sign up', exact: true }).click()

    const email = page.getByRole('textbox', { name: 'Email', exact: true })
    await page.getByText('That email is already taken', { exact: true }).waitFor()
    assert.equal(await email.getAttribute('aria-invalid'), 'true')
    assert.equal(
      await page.locator(`#${await email.getAttribute('aria-describedby')}`).textContent(),
      'That email is already taken'
    )
    assert.equal(new URL(page.url()).pathname, '/signup')
    assert.equal(
      await db
        .from('users')
        .count('* as n')
        .first()
        .then((r) => Number(r.n)),
      1
    )
  })

  test('Sign in: with the right password I see the list', async ({ visit }) => {
    await makePerson('sam@example.com')
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/login')

    await fillAccount(page, 'sam@example.com', PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()

    await page.waitForURL((url) => url.pathname === '/')
    await row(page, 'Buy milk').waitFor()
  })

  test('Wrong password: I stay signed out and am told the email or password is wrong', async ({
    visit,
    assert,
  }) => {
    await makePerson('sam@example.com')
    const page = await visit('/login')

    await fillAccount(page, 'sam@example.com', 'not my password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()

    await page
      .getByRole('alert')
      .getByText('The email or password is wrong', { exact: true })
      .waitFor()
    assert.equal(new URL(page.url()).pathname, '/login')
    await page.goto(new URL('/', page.url()).href)
    await page.waitForURL((url) => url.pathname === '/login')
  })

  test('Not signed in: I am asked to sign in, and no todos are shown', async ({
    visit,
    assert,
  }) => {
    await Todo.create({ title: 'Buy milk', done: false })

    const page = await visit('/')

    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, '/login')
    await page.assertNotExists(page.getByText('Buy milk'))
    await page.assertNotExists(page.getByRole('list', { name: 'Todos' }))
  })

  test('Sign in and out: choosing Sign out ends the session', async ({ visit, browserContext }) => {
    await browserContext.loginAs(await makePerson('sam@example.com'))
    const page = await visit('/')

    await signOut(page)

    await page.waitForURL((url) => url.pathname === '/login')
    await page.goto(new URL('/', page.url()).href)
    await page.waitForURL((url) => url.pathname === '/login')
  })
})

test.group('Show who did what', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Someone else changes my todo: it shows me as creator and them as last changed by', async ({
    visit,
    browser,
    browserContext,
  }) => {
    await browserContext.loginAs(await makePerson('me@example.com'))
    const mine = await visit('/')
    await mine.getByRole('textbox', { name: 'New todo title', exact: true }).fill('Buy milk')
    await mine.getByRole('button', { name: 'Add', exact: true }).click()
    await row(mine, 'Buy milk').waitFor()

    const samContext = await browser.newContext()
    await samContext.loginAs(await makePerson('sam@example.com'))
    const theirs = await samContext.newPage()
    await theirs.goto(mine.url())
    await chooseTaskAction(row(theirs, 'Buy milk'), 'Rename')
    await theirs.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
    await theirs.getByRole('button', { name: 'Save', exact: true }).click()
    await row(theirs, 'Buy oat milk').waitFor()

    await mine.reload()
    const todo = row(mine, 'Buy oat milk')
    await mine.assertElementsText(todo.locator('.todo__people > span'), [
      'Added by me@example.com',
      'Last changed by sam@example.com',
    ])
    await samContext.close()
  })

  test('Todos from before accounts: it keeps its title and done state and shows no creator', async ({
    visit,
    browserContext,
  }) => {
    await db.table('todos').insert({
      title: 'Buy milk',
      done: true,
      created_at: new Date(),
      updated_at: new Date(),
    })
    await browserContext.loginAs(await makePerson('me@example.com'))

    const page = await visit('/')

    const todo = row(page, 'Buy milk')
    await page.assertChecked(todo.getByRole('checkbox', { name: 'Done' }))
    await page.assertNotExists(todo.getByText('Added by', { exact: false }))
    await page.assertNotExists(todo.getByText('Last changed by', { exact: false }))
  })
})
