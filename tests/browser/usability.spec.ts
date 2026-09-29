/// <reference lib="dom" />
import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import type { Locator, Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { makePerson } from '#tests/support/people'

/**
 * Change 05, usability, in the browser: real key presses only where the
 * scenario says keyboard, focus checked after every action, layouts at
 * several widths, and an automated accessibility check (axe-core). Every
 * test runs inside a transaction that is rolled back afterwards.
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

async function isFocused(locator: Locator) {
  return locator.evaluate((element) => element === document.activeElement)
}

/**
 * Press Tab (or Shift+Tab) until `target` has focus, as a keyboard user
 * would. Fails if it isn't reached.
 */
async function tabTo(page: Page, target: Locator, { backwards = false } = {}) {
  for (let presses = 0; presses < 60; presses++) {
    if (await isFocused(target)) return
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab')
  }
  throw new Error(`Tab never reached ${target}`)
}

/**
 * Wait until focus is on `target` (focus is placed once the list has
 * reloaded).
 */
async function focusLandsOn(target: Locator) {
  await target.waitFor()
  await target
    .page()
    .waitForFunction((element) => element === document.activeElement, await target.elementHandle())
}

test.group('Everything by keyboard', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Work without a mouse: add, rename, cancel another rename and delete by keyboard; each happens once and I can carry on each time', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const newTitle = page.getByRole('textbox', { name: 'New todo title', exact: true })

    // Add three todos, typing each straight after the last.
    await tabTo(page, newTitle)
    for (const title of ['Buy milk', 'Walk the dog', 'Call mum']) {
      await page.keyboard.type(title)
      await page.keyboard.press('Enter')
      await row(page, title).waitFor()
      await focusLandsOn(newTitle)
      assert.equal(await newTitle.inputValue(), '')
    }

    // Rename "Walk the dog".
    const renameDog = row(page, 'Walk the dog').getByRole('button', { name: 'Rename' })
    await tabTo(page, renameDog)
    await page.keyboard.press('Enter')
    const titleField = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await focusLandsOn(titleField)
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Walk the cat')
    await page.keyboard.press('Enter')
    await focusLandsOn(row(page, 'Walk the cat').getByRole('button', { name: 'Rename' }))

    // Start renaming "Buy milk", then cancel with Escape.
    const renameMilk = row(page, 'Buy milk').getByRole('button', { name: 'Rename' })
    await tabTo(page, renameMilk)
    await page.keyboard.press('Space')
    await focusLandsOn(titleField)
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Buy bread')
    await page.keyboard.press('Escape')
    await focusLandsOn(renameMilk)

    // Delete "Call mum" (at the top): focus moves to the next todo's Delete.
    const deleteMum = row(page, 'Call mum').getByRole('button', { name: 'Delete' })
    await tabTo(page, deleteMum, { backwards: true })
    await page.keyboard.press('Enter')
    await focusLandsOn(row(page, 'Walk the cat').getByRole('button', { name: 'Delete' }))

    // Carry on without clicking: back to the add field and add one more.
    await tabTo(page, newTitle, { backwards: true })
    await page.keyboard.type('Post the letter')
    await page.keyboard.press('Enter')
    await row(page, 'Post the letter').waitFor()

    assert.deepEqual(await titles(page), ['Post the letter', 'Walk the cat', 'Buy milk'])
    const stored = await Todo.query().orderBy('id')
    assert.deepEqual(
      stored.map((todo) => todo.title),
      ['Buy milk', 'Walk the cat', 'Post the letter']
    )
  })

  test('marking done with Space in the Open view moves focus to the next todo, never to nothing', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.createMany([
      { title: 'Buy milk', done: false },
      { title: 'Walk the dog', done: false },
    ])
    const page = await visit('/?filter=open')

    const walkDone = row(page, 'Walk the dog').getByRole('checkbox', { name: 'Done' })
    await tabTo(page, walkDone)
    await page.keyboard.press('Space')

    await page.getByRole('link', { name: 'Open 1', exact: true }).waitFor()
    await focusLandsOn(row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }))
  })

  test('deleting the last todo by keyboard puts focus on "New todo title"', async ({
    visit,
    browserContext,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')

    await tabTo(page, row(page, 'Buy milk').getByRole('button', { name: 'Delete' }))
    await page.keyboard.press('Enter')

    await page.getByText('No todos yet.', { exact: true }).waitFor()
    await focusLandsOn(page.getByRole('textbox', { name: 'New todo title', exact: true }))
  })

  test("resolving a conflict by keyboard leaves focus on the todo's Rename button", async ({
    visit,
    browserContext,
  }) => {
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')

    await tabTo(page, row(page, 'Buy milk').getByRole('button', { name: 'Rename' }))
    await page.keyboard.press('Enter')
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Buy soy milk')
    await db.from('todos').where('id', todo.id).update({ title: 'Buy oat milk', version: 2 })
    await page.keyboard.press('Enter')

    const anyway = page.getByRole('button', { name: 'Save mine anyway', exact: true })
    await focusLandsOn(page.getByRole('textbox', { name: 'Todo title', exact: true }))
    await tabTo(page, anyway)
    await page.keyboard.press('Enter')

    await focusLandsOn(row(page, 'Buy soy milk').getByRole('button', { name: 'Rename' }))
  })

  test('retrying a failed add by keyboard leaves focus in "New todo title"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    await page.route('**/api/todos', (route) =>
      route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue()
    )
    const newTitle = page.getByRole('textbox', { name: 'New todo title', exact: true })
    await tabTo(page, newTitle)
    await page.keyboard.type('Buy milk')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor()
    await focusLandsOn(newTitle)

    await page.unroute('**/api/todos')
    await tabTo(page, page.getByRole('button', { name: 'Retry', exact: true }))
    await page.keyboard.press('Enter')

    await row(page, 'Buy milk').waitFor()
    await focusLandsOn(newTitle)
    assert.lengthOf(await Todo.all(), 1)
  })

  test('focus is always visible: every kind of control shows an outline when reached by Tab', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')

    const controls = [
      page.getByRole('textbox', { name: 'New todo title', exact: true }),
      page.getByRole('combobox', { name: 'New todo priority' }),
      page.getByRole('link', { name: 'All 1', exact: true }),
      row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }),
      row(page, 'Buy milk').getByRole('combobox', { name: 'Project' }),
      row(page, 'Buy milk').getByRole('button', { name: 'Rename' }),
      page.getByRole('button', { name: 'Sign out' }),
    ]
    for (const control of controls) {
      await tabTo(page, control, { backwards: true })
      const outline = await control.evaluate((element) => {
        const style = getComputedStyle(element)
        return { style: style.outlineStyle, width: style.outlineWidth }
      })
      assert.notEqual(outline.style, 'none', `${control} has a visible outline`)
      assert.notEqual(outline.width, '0px', `${control} has a visible outline`)
    }
  })
})

test.group('Feedback says what is happening now', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('A success, then a problem: I see only the failure, next to its field, with no leftover "Saved"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const status = page.getByRole('status').filter({ hasText: /Sav/ })

    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill('Buy milk')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()

    await row(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
    const field = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await field.fill('a'.repeat(201))
    await page.getByRole('button', { name: 'Save', exact: true }).click()

    const message = "Title can't be longer than 200 characters (this one has 201)"
    await page.getByRole('alert').getByText(message, { exact: true }).waitFor()
    assert.equal(await status.count(), 0)
    assert.equal(await page.getByText('Saved', { exact: true }).count(), 0)
    const describedBy = await field.getAttribute('aria-describedby')
    assert.equal(await page.locator(`#${describedBy}`).textContent(), message)
  })

  test('a failed change of a todo shows its error inside that todo, tied to its controls', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.createMany([
      { title: 'Buy milk', done: false },
      { title: 'Walk the dog', done: false },
    ])
    const page = await visit('/')
    await page.route('**/api/todos/*', (route) =>
      route.request().method() === 'PATCH' ? route.abort('internetdisconnected') : route.continue()
    )

    const checkbox = row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' })
    await checkbox.check()

    const error = row(page, 'Buy milk').getByRole('alert')
    await error
      .getByText("Couldn't reach the server, so this wasn't saved.", { exact: true })
      .waitFor()
    assert.equal(await row(page, 'Walk the dog').getByRole('alert').count(), 0)
    assert.equal(await checkbox.getAttribute('aria-describedby'), await error.getAttribute('id'))
    await page.assertNotChecked(checkbox)
  })
})

test.group('Works on any screen', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  const LONG = 'Supercalifragilisticexpialidocious'.repeat(5).slice(0, 170)

  async function everythingFits(
    page: Page,
    width: number,
    assert: { isTrue(v: boolean, m?: string): void }
  ) {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    const widest = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 0.5)
        .slice(0, 5)
        .map((element) => `${element.tagName.toLowerCase()}.${element.className}`)
    )
    assert.isTrue(
      overflow <= 0,
      `no sideways scrolling at ${width}px (overflow ${overflow}px: ${widest.join(', ')})`
    )

    const outside = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a, input, select')]
        .filter((element) => element.offsetParent !== null && !element.closest('.sr-only'))
        .filter((element) => {
          const box = element.getBoundingClientRect()
          return box.left < 0 || box.right > window.innerWidth + 0.5 || box.width === 0
        })
        .map((element) => element.getAttribute('aria-label') ?? element.textContent?.trim())
    )
    assert.isTrue(
      outside.length === 0,
      `every control is on screen at ${width}px: ${outside.join(', ')}`
    )
  }

  test('A phone with long titles: at 390 pixels wide every action is visible and works', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson(`${'long.name'.repeat(4)}@example.com`))
    const errands = await Project.create({ title: `Errands ${LONG}`.slice(0, 120) })
    await Todo.createMany([
      { title: `${LONG} one`, done: false },
      { title: `${LONG} two`, done: false, projectId: errands.id },
    ])
    const page = await visit('/')
    await page.setViewportSize({ width: 390, height: 844 })

    await everythingFits(page, 390, assert)

    const one = row(page, `${LONG} one`)
    await one.getByRole('checkbox', { name: 'Done' }).check()
    await page.getByRole('link', { name: 'Done 1', exact: true }).waitFor()
    await one.getByRole('combobox', { name: 'Priority' }).selectOption('High')
    await one.getByRole('combobox', { name: 'Project' }).selectOption({ index: 1 })
    await page.getByRole('navigation', { name: 'Projects' }).getByRole('link').nth(2).click()
    await page.getByRole('link', { name: 'All 2', exact: true }).waitFor()
    await everythingFits(page, 390, assert)

    await row(page, `${LONG} two`).getByRole('button', { name: 'Rename' }).click()
    await everythingFits(page, 390, assert)
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Short')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await row(page, 'Short').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('link', { name: 'All 1', exact: true }).waitFor()

    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(`${LONG} three`)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await row(page, `${LONG} three`).waitFor()
    await everythingFits(page, 390, assert)
  })

  for (const width of [320, 720, 1440]) {
    test(`Works on any screen: at ${width} pixels wide${width === 720 ? ' (1440 at 200% zoom)' : ''} nothing scrolls sideways and every action is on screen`, async ({
      visit,
      browserContext,
      assert,
    }) => {
      await browserContext.loginAs(await makePerson())
      const home = await Project.create({ title: 'Home' })
      await Todo.createMany([
        { title: `${LONG} one`, done: true, projectId: home.id },
        { title: 'x'.repeat(250), done: false },
      ])
      const page = await visit(`/?project=${home.id}`)
      await page.setViewportSize({ width, height: 900 })
      await everythingFits(page, width, assert)

      await page.goto(new URL('/', page.url()).href)
      await page.getByRole('list', { name: 'Titles to fix' }).waitFor()
      await everythingFits(page, width, assert)

      await page.getByRole('button', { name: 'Sign out' }).click()
      await page.waitForURL((url) => url.pathname === '/login')
      await everythingFits(page, width, assert)
    })
  }
})

test.group('Screen readers can follow', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  test('Hear an error: a title that is too long is announced once and tied to the title field', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')
    const message = "Title can't be longer than 200 characters (this one has 201)"

    await row(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
    const field = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await field.fill('a'.repeat(201))
    await page.keyboard.press('Enter')
    await page.getByRole('alert').getByText(message, { exact: true }).waitFor()

    const announcing = page
      .locator('[role="alert"], [role="status"], [aria-live]')
      .filter({ hasText: message })
    assert.equal(await announcing.count(), 1)
    assert.equal(await field.getAttribute('aria-invalid'), 'true')
    const describedBy = await field.getAttribute('aria-describedby')
    assert.equal(await page.locator(`#${describedBy}`).getAttribute('role'), 'alert')
    assert.equal(await page.locator(`#${describedBy}`).textContent(), message)
  })

  test('states are exposed: done, the chosen filter and the chosen project', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.create({ title: 'Buy milk', done: true, projectId: home.id })
    const page = await visit(`/?project=${home.id}&filter=done`)

    await page.assertChecked(row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }))
    assert.equal(
      await page.getByRole('link', { name: 'Done 1', exact: true }).getAttribute('aria-current'),
      'page'
    )
    assert.equal(
      await page
        .getByRole('navigation', { name: 'Projects' })
        .getByRole('link', { name: 'Home 1', exact: true })
        .getAttribute('aria-current'),
      'page'
    )
    assert.isNull(
      await page.getByRole('link', { name: 'All 1', exact: true }).getAttribute('aria-current')
    )
  })
})

/**
 * The violations as text, so a failing run shows what is wrong.
 */
function show(found: string[]) {
  return found.join('\n')
}

test.group('Automated accessibility check (axe-core)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function violations(page: Page): Promise<string[]> {
    const results = await new AxeBuilder({ page }).analyze()
    return results.violations.map(
      (violation) =>
        `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(' ')).join('; ')})`
    )
  }

  test('the sign-in and sign-up pages have no violations, with and without errors', async ({
    visit,
    assert,
  }) => {
    const page = await visit('/login')
    assert.equal(await violations(page).then(show), '')

    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('nobody@example.com')
    await page.getByLabel('Password', { exact: true }).fill('wrong password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('alert').waitFor()
    assert.equal(await violations(page).then(show), '')

    await page.goto(new URL('/signup', page.url()).href)
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('sam')
    await page.getByRole('button', { name: 'Sign up', exact: true }).click()
    await page.getByText('Enter a valid email address', { exact: true }).waitFor()
    assert.equal(await violations(page).then(show), '')
  })

  for (const theme of ['light', 'dark']) {
    test(`the list has no violations in its main states (${theme} theme)`, async ({
      visit,
      browserContext,
      assert,
    }) => {
      await browserContext.loginAs(await makePerson())
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const page = await visit('/')
      assert.equal(await violations(page).then(show), '', 'empty list')

      const home = await Project.create({ title: 'Home' })
      await Todo.createMany([
        { title: 'Buy milk', done: true, priority: 'high', projectId: home.id },
        { title: 'Walk the dog', done: false, priority: 'low' },
      ])
      await db.table('todos').insert({
        title: 'x'.repeat(250),
        done: false,
        created_at: new Date(),
        updated_at: new Date(),
      })
      await page.goto(new URL(`/?project=${home.id}`, page.url()).href)
      await row(page, 'Buy milk').waitFor()
      assert.equal(await violations(page).then(show), '', 'a project with todos, and titles to fix')

      await row(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
      await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('a'.repeat(201))
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await page.getByRole('alert').first().waitFor()
      assert.equal(await violations(page).then(show), '', 'rename open with an error')

      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.getByRole('button', { name: 'Delete project', exact: true }).click()
      await page.getByText('still has todos', { exact: false }).waitFor()
      assert.equal(await violations(page).then(show), '', 'a refused project delete')
    })
  }
})
