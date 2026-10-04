/// <reference lib="dom" />
import Todo from '#models/todo'
import Project from '#models/project'
import { test } from '@japa/runner'
import type { Locator, Page } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import db from '@adonisjs/lucid/services/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { makePerson } from '#tests/support/people'
import { chooseTaskAction, signOut } from '#tests/support/task_row'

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

async function storedTitles() {
  const stored = await Todo.query().orderBy('id')
  return stored.map(({ title }) => title)
}

async function isFocused(locator: Locator) {
  return locator.evaluate((element) => element === document.activeElement)
}

/**
 * A task's "Task actions" menu button (change 06).
 */
function actions(taskRow: Locator) {
  return taskRow.getByRole('button', { name: 'Task actions', exact: true })
}

/**
 * With a menu open (by Enter or Space on its button), move to `name` with
 * the arrow keys and choose it with Enter, as a keyboard user would.
 */
async function chooseByKeyboard(page: Page, name: string) {
  const focused = () =>
    page.evaluate(() =>
      document.activeElement?.getAttribute('role')?.startsWith('menuitem')
        ? document.activeElement.textContent?.trim()
        : null
    )
  // The menu focuses its first item once it has opened.
  await page.waitForFunction(() =>
    document.activeElement?.getAttribute('role')?.startsWith('menuitem')
  )
  for (let presses = 0; presses < 30; presses++) {
    const current = await focused()
    if (current === name) {
      await page.keyboard.press('Enter')
      return
    }
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(
      (before) => document.activeElement?.textContent?.trim() !== before,
      current,
      { timeout: 2000 }
    )
  }
  throw new Error(`The menu has no "${name}"`)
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

/**
 * Wait until focus is on `target`, then until the page has settled (no
 * requests in flight, a moment for React to render), and check focus is
 * still there: focus that lands and is then lost with a re-rendered control
 * fails this.
 */
async function focusSettlesOn(target: Locator, assert: { isTrue(v: boolean, m?: string): void }) {
  await focusLandsOn(target)
  await target.page().waitForLoadState('networkidle')
  await target.page().waitForTimeout(300)
  assert.isTrue(await isFocused(target), `focus stays on ${target}`)
}

/**
 * Hold back the requests `matches` picks until `release()` is called, as a
 * slow server would; others pass straight through.
 */
async function holdRequests(page: Page, url: string, matches: (method: string) => boolean) {
  let release!: () => void
  const released = new Promise<void>((resolve) => (release = resolve))
  let held = 0
  await page.route(url, async (route) => {
    if (matches(route.request().method())) {
      held++
      await released
    }
    await route.continue()
  })
  return { release, held: () => held }
}

/**
 * Hold back each request `matches` picks separately: `release(n)` lets the
 * n-th one (from 1) through, so a test can finish one save while the next
 * is still on its way.
 */
/**
 * Wait until `n` requests have been held.
 */
async function expectHeld(hold: { held(): number }, n: number) {
  for (let tries = 0; tries < 100 && hold.held() < n; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  if (hold.held() !== n) throw new Error(`expected ${n} held requests, saw ${hold.held()}`)
}

async function holdEachRequest(page: Page, url: string, matches: (method: string) => boolean) {
  const gates: { promise: Promise<void>; open: () => void }[] = []
  const gate = (index: number) => {
    while (gates.length <= index) {
      let open!: () => void
      const promise = new Promise<void>((resolve) => (open = resolve))
      gates.push({ promise, open })
    }
    return gates[index]
  }
  let held = 0
  await page.route(url, async (route) => {
    if (matches(route.request().method())) await gate(held++).promise
    await route.continue()
  })
  return { release: (n: number) => gate(n - 1).open(), held: () => held }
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

    // Rename "Walk the dog" from its actions menu (change 06).
    const dogActions = actions(row(page, 'Walk the dog'))
    await tabTo(page, dogActions)
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Rename')
    const titleField = page.getByRole('textbox', { name: 'Todo title', exact: true })
    await focusLandsOn(titleField)
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Walk the cat')
    await page.keyboard.press('Enter')
    await focusLandsOn(actions(row(page, 'Walk the cat')))

    // Start renaming "Buy milk", then cancel with Escape.
    const milkActions = actions(row(page, 'Buy milk'))
    await tabTo(page, milkActions)
    await page.keyboard.press('Space')
    await chooseByKeyboard(page, 'Rename')
    await focusLandsOn(titleField)
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Buy bread')
    await page.keyboard.press('Escape')
    await focusLandsOn(milkActions)

    // Delete "Call mum" (at the top): focus moves to the next todo's actions.
    const mumActions = actions(row(page, 'Call mum'))
    await tabTo(page, mumActions, { backwards: true })
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Delete')
    await focusLandsOn(actions(row(page, 'Walk the cat')))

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

    await tabTo(page, actions(row(page, 'Buy milk')))
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Delete')

    await page.getByText('No todos yet.', { exact: true }).waitFor()
    await focusLandsOn(page.getByRole('textbox', { name: 'New todo title', exact: true }))
  })

  test("resolving a conflict by keyboard leaves focus on the todo's actions button (its Rename button before change 06)", async ({
    visit,
    browserContext,
  }) => {
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')

    await tabTo(page, actions(row(page, 'Buy milk')))
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Rename')
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Buy soy milk')
    await db.from('todos').where('id', todo.id).update({ title: 'Buy oat milk', version: 2 })
    await page.keyboard.press('Enter')

    const anyway = page.getByRole('button', { name: 'Save mine anyway', exact: true })
    await focusLandsOn(page.getByRole('textbox', { name: 'Todo title', exact: true }))
    await tabTo(page, anyway)
    await page.keyboard.press('Enter')

    await focusLandsOn(actions(row(page, 'Buy soy milk')))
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

  test("Focus never on nothing: someone deletes the todo I am renaming; after Save, Escape puts focus on the next todo's actions button", async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const buyMilk = await Todo.create({ title: 'Buy milk', done: false })
    const walkDog = await Todo.create({ title: 'Walk the dog', done: false })
    const page = await visit('/')
    await row(page, 'Buy milk').waitFor()
    assert.deepEqual(await titles(page), ['Walk the dog', 'Buy milk'])

    await tabTo(page, actions(row(page, 'Walk the dog')))
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Rename')
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Walk the cat')
    await walkDog.delete()
    await page.keyboard.press('Enter')
    await page
      .getByRole('alert')
      .getByText("This todo was deleted by someone else, so it can't be saved.", { exact: true })
      .waitFor()

    await page.keyboard.press('Escape')

    await focusSettlesOn(actions(row(page, 'Buy milk')), assert)
    assert.deepEqual(await titles(page), ['Buy milk'])
    const stored = await Todo.all()
    assert.deepEqual(
      stored.map(({ id, title }) => ({ id, title })),
      [{ id: buyMilk.id, title: 'Buy milk' }]
    )
  })

  test('Focus never on nothing: someone deletes the only todo I am renaming; after Save, Cancel puts focus on "New todo title"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')

    await tabTo(page, actions(row(page, 'Buy milk')))
    await page.keyboard.press('Enter')
    await chooseByKeyboard(page, 'Rename')
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Buy bread')
    await todo.delete()
    await page.keyboard.press('Enter')
    await page
      .getByRole('alert')
      .getByText("This todo was deleted by someone else, so it can't be saved.", { exact: true })
      .waitFor()
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
    await tabTo(page, cancel)
    await page.keyboard.press('Enter')

    await page.getByText('No todos yet.', { exact: true }).waitFor()
    await focusSettlesOn(page.getByRole('textbox', { name: 'New todo title', exact: true }), assert)
    assert.lengthOf(await Todo.all(), 0)
  })

  test('Work without a mouse: what I type while an add is still saving is kept when the reply arrives', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const adds = await holdRequests(page, '**/api/todos', (method) => method === 'POST')
    const newTitle = page.getByRole('textbox', { name: 'New todo title', exact: true })

    await tabTo(page, newTitle)
    await page.keyboard.type('Buy milk')
    await page.keyboard.press('Enter')
    await page.getByRole('status').getByText('Saving…', { exact: true }).waitFor()
    assert.equal(adds.held(), 1)
    await page.keyboard.type(' Walk the dog')
    adds.release()

    await row(page, 'Buy milk').waitFor()
    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    assert.equal(await newTitle.inputValue(), ' Walk the dog')
    assert.deepEqual(await titles(page), ['Buy milk'])
    assert.deepEqual(await storedTitles(), ['Buy milk'])

    // The kept text is a todo of its own: adding it adds it once.
    await page.keyboard.press('Enter')
    await row(page, 'Walk the dog').waitFor()
    assert.equal(await newTitle.inputValue(), '')
    assert.deepEqual(await titles(page), ['Walk the dog', 'Buy milk'])
  })

  test('Work without a mouse: text that replaces the title while an add is saving is kept as typed', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const page = await visit('/')
    const adds = await holdRequests(page, '**/api/todos', (method) => method === 'POST')
    const newTitle = page.getByRole('textbox', { name: 'New todo title', exact: true })

    await tabTo(page, newTitle)
    await page.keyboard.type('Buy milk')
    await page.keyboard.press('Enter')
    await page.getByRole('status').getByText('Saving…', { exact: true }).waitFor()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Walk the dog')
    adds.release()

    await row(page, 'Buy milk').waitFor()
    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    assert.equal(await newTitle.inputValue(), 'Walk the dog')
    assert.deepEqual(await storedTitles(), ['Buy milk'])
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
      row(page, 'Buy milk').getByRole('button', { name: 'Priority: Normal' }),
      actions(row(page, 'Buy milk')),
      page.getByRole('navigation', { name: 'Sidebar' }).getByRole('link', { name: 'All tasks' }),
      page.getByRole('button', { name: 'Account menu' }),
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

    await chooseTaskAction(row(page, 'Buy milk'), 'Rename')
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

  test('No false "Saved": a second change to a todo while the first is still saving is saved after it, and only then does it say "Saved"', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')
    const changes = await holdEachRequest(page, '**/api/todos/*', (method) => method === 'PATCH')
    const checkbox = row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' })
    const priority = row(page, 'Buy milk').getByRole('button', { name: /^Priority: / })
    const status = page.getByRole('status').filter({ hasText: /Sav/ })

    await checkbox.check()
    await page.getByRole('status').getByText('Saving…', { exact: true }).waitFor()
    await priority.click() // Normal → High (change 06: the badge)
    assert.equal(changes.held(), 1)
    assert.equal(await page.getByText('Saved', { exact: true }).count(), 0)

    // The first is saved; the second is still on its way: not "Saved" yet.
    changes.release(1)
    await expectHeld(changes, 2)
    await todo.refresh()
    assert.deepEqual(
      { done: todo.done, priority: todo.priority },
      { done: true, priority: 'normal' }
    )
    await page.waitForTimeout(300)
    assert.deepEqual(await status.allTextContents(), ['Saving…'])

    changes.release(2)
    await page.getByRole('status').getByText('Saved', { exact: true }).waitFor()
    assert.equal(changes.held(), 2)
    await todo.refresh()
    assert.deepEqual({ done: todo.done, priority: todo.priority }, { done: true, priority: 'high' })
    await page.assertChecked(checkbox)
    assert.equal(await priority.getAttribute('aria-label'), 'Priority: High')
    await page.getByRole('link', { name: 'Done 1', exact: true }).waitFor()
  })

  test('No false "Saved": when the first of two quick changes fails, neither is said to be saved and the row says so', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const todo = await Todo.create({ title: 'Buy milk', done: false })
    const page = await visit('/')
    let release!: () => void
    const released = new Promise<void>((resolve) => (release = resolve))
    let sent = 0
    await page.route('**/api/todos/*', async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      sent++
      await released
      await route.abort('internetdisconnected')
    })
    const checkbox = row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' })
    const priority = row(page, 'Buy milk').getByRole('button', { name: /^Priority: / })

    await checkbox.check()
    await page.getByRole('status').getByText('Saving…', { exact: true }).waitFor()
    await priority.click() // Normal → High (change 06: the badge)
    release()

    await row(page, 'Buy milk')
      .getByRole('alert')
      .getByText("Couldn't reach the server, so this wasn't saved.", { exact: true })
      .waitFor()
    assert.equal(sent, 1)
    assert.equal(await page.getByRole('status').filter({ hasText: /Sav/ }).count(), 0)
    await page.assertNotChecked(checkbox)
    assert.equal(await priority.getAttribute('aria-label'), 'Priority: Normal')
    await todo.refresh()
    assert.deepEqual(
      { done: todo.done, priority: todo.priority },
      { done: false, priority: 'normal' }
    )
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
    // Change 06: the priority badge, Move to in the actions menu, and the
    // sidebar behind "Open menu".
    await one.getByRole('button', { name: 'Priority: Normal', exact: true }).click()
    await one.getByRole('button', { name: 'Priority: High', exact: true }).waitFor()
    await chooseTaskAction(one, errands.title)
    await page.getByText('No todos yet.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Open menu', exact: true }).click()
    await everythingFits(page, 390, assert)
    await page.getByRole('dialog').getByRole('link', { name: errands.title, exact: true }).click()
    await page.getByRole('link', { name: 'All 2', exact: true }).waitFor()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await everythingFits(page, 390, assert)

    await chooseTaskAction(row(page, `${LONG} two`), 'Rename')
    await everythingFits(page, 390, assert)
    await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Short')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await chooseTaskAction(row(page, 'Short'), 'Delete')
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
      const page = await visit(`/projects/${home.id}`)
      await page.setViewportSize({ width, height: 900 })
      await everythingFits(page, width, assert)

      await page.goto(new URL('/', page.url()).href)
      await page.getByRole('list', { name: 'Titles to fix' }).waitFor()
      await everythingFits(page, width, assert)

      await signOut(page)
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

    await chooseTaskAction(row(page, 'Buy milk'), 'Rename')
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

  test('Hear an error: signing up with a taken email announces "That email is already taken" once, tied to Email, with focus there', async ({
    visit,
    assert,
  }) => {
    await makePerson('sam@example.com')
    const page = await visit('/signup')
    const email = page.getByRole('textbox', { name: 'Email', exact: true })
    const password = page.getByLabel('Password', { exact: true })
    const message = 'That email is already taken'

    await email.fill('sam@example.com')
    await password.fill('correct horse battery')
    await password.press('Enter')
    await page.getByRole('alert').getByText(message, { exact: true }).waitFor()

    const announcing = page
      .locator('[role="alert"], [role="status"], [aria-live]')
      .filter({ hasText: message })
    assert.equal(await announcing.count(), 1)
    assert.equal(await page.getByRole('alert').count(), 1)
    assert.equal(await email.getAttribute('aria-invalid'), 'true')
    const describedBy = await email.getAttribute('aria-describedby')
    assert.equal(await page.locator(`#${describedBy}`).getAttribute('role'), 'alert')
    assert.equal(await page.locator(`#${describedBy}`).textContent(), message)
    assert.equal(await password.getAttribute('aria-invalid'), 'false')
    assert.isTrue(await isFocused(email))
  })

  test('Hear an error: signing up with a short password and a bad email announces each error once, tied to its own field', async ({
    visit,
    assert,
  }) => {
    const page = await visit('/signup')
    const email = page.getByRole('textbox', { name: 'Email', exact: true })
    const password = page.getByLabel('Password', { exact: true })

    // The password alone is wrong: its error is announced, focus is in Password.
    await email.fill('sam@example.com')
    await password.fill('short')
    await password.press('Enter')
    const tooShort = 'Use at least 8 characters'
    await page.getByRole('alert').getByText(tooShort, { exact: true }).waitFor()
    assert.deepEqual(await page.getByRole('alert').allTextContents(), [tooShort])
    const passwordError = await password.getAttribute('aria-describedby')
    assert.equal(await page.locator(`#${passwordError}`).textContent(), tooShort)
    assert.equal(await password.getAttribute('aria-invalid'), 'true')
    assert.isTrue(await isFocused(password))

    // Submitting the same again announces it again (a new alert), once.
    const firstAlert = await page.getByRole('alert').elementHandle()
    await password.press('Enter')
    await page.waitForFunction((element) => !element?.isConnected, firstAlert)
    await page.getByRole('alert').getByText(tooShort, { exact: true }).waitFor()
    assert.deepEqual(await page.getByRole('alert').allTextContents(), [tooShort])

    // Both wrong: one alert each, focus on the first (Email).
    await email.fill('sam')
    await password.press('Enter')
    const invalid = 'Enter a valid email address'
    await page.getByRole('alert').getByText(invalid, { exact: true }).waitFor()
    assert.deepEqual(await page.getByRole('alert').allTextContents(), [invalid, tooShort])
    const emailError = await email.getAttribute('aria-describedby')
    assert.equal(await page.locator(`#${emailError}`).textContent(), invalid)
    assert.equal(await page.locator(`#${passwordError}`).textContent(), tooShort)
    assert.isTrue(await isFocused(email))
  })

  test('states are exposed: done, the chosen filter and the chosen project', async ({
    visit,
    browserContext,
    assert,
  }) => {
    await browserContext.loginAs(await makePerson())
    const home = await Project.create({ title: 'Home' })
    await Todo.create({ title: 'Buy milk', done: true, projectId: home.id })
    const page = await visit(`/projects/${home.id}?filter=done`)

    await page.assertChecked(row(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }))
    assert.equal(
      await page.getByRole('link', { name: 'Done 1', exact: true }).getAttribute('aria-current'),
      'page'
    )
    assert.equal(
      await page
        .getByRole('navigation', { name: 'Sidebar' })
        .getByRole('link', { name: 'Home', exact: true })
        .getAttribute('aria-current'),
      'page'
    )
    assert.isNull(
      await page.getByRole('link', { name: 'All 1', exact: true }).getAttribute('aria-current')
    )
  })
})

/**
 * The axe-core tags for WCAG 2.2 level AA: every A and AA rule of WCAG 2.0,
 * 2.1 and 2.2.
 */
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa']

/**
 * The violations as text, so a failing run shows what is wrong.
 */
function show(found: string[]) {
  return found.join('\n')
}

test.group('Automated accessibility check (axe-core)', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())

  async function violations(page: Page, only?: string): Promise<string[]> {
    /**
     * Rows and menus fade in (change 06); measure contrast once they have.
     */
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== 'running')
    )
    /**
     * WCAG 2.0, 2.1 and 2.2 A and AA (target size included), plus axe's
     * best practices.
     */
    const builder = new AxeBuilder({ page }).withTags([...WCAG_22_AA, 'best-practice'])
    if (only) builder.include(only)
    const results = await builder.analyze()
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
    await page.getByRole('heading', { name: 'Sign in' }).waitFor()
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
      await page.getByText('No todos yet.', { exact: true }).waitFor()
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
      const me = await db.from('users').firstOrFail()
      await db.table('project_stars').insert({
        user_id: me.id,
        project_id: home.id,
        created_at: new Date(),
      })
      await page.goto(new URL(`/projects/${home.id}`, page.url()).href)
      await row(page, 'Buy milk').waitFor()
      assert.equal(
        await violations(page).then(show),
        '',
        'a project with todos (a done one), its tab, and titles to fix'
      )

      // Change 06: All tasks with done, high and low rows, a selection, and
      // the menus open; the Projects page.
      await page.goto(new URL('/all', page.url()).href)
      await row(page, 'Walk the dog').hover()
      await row(page, 'Walk the dog').getByRole('checkbox', { name: 'Select' }).check()
      await page.getByText('1 selected', { exact: true }).waitFor()
      assert.equal(await violations(page).then(show), '', 'All tasks, with a selection')
      await row(page, 'Walk the dog').getByRole('button', { name: 'Task actions' }).click()
      await page.getByRole('menu').waitFor()
      /**
       * An open menu hides the rest of the page from screen readers (Radix's
       * modal menu), so only the menu itself is checked.
       */
      assert.equal(await violations(page, '[role="menu"]').then(show), '', 'a task actions menu')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menu').waitFor()
      assert.equal(await violations(page, '[role="menu"]').then(show), '', 'the account menu')
      await page.keyboard.press('Escape')
      await page.goto(new URL('/projects', page.url()).href)
      await page.getByRole('heading', { name: 'Projects' }).waitFor()
      assert.equal(await violations(page).then(show), '', 'the Projects page')

      await page.goto(new URL(`/projects/${home.id}`, page.url()).href)
      await row(page, 'Buy milk').waitFor()

      await chooseTaskAction(row(page, 'Buy milk'), 'Rename')
      await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('a'.repeat(201))
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await page.getByRole('alert').first().waitFor()
      assert.equal(await violations(page).then(show), '', 'rename open with an error')

      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await page.getByRole('button', { name: 'Project actions', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Delete project', exact: true }).click()
      await page.getByText('still has todos', { exact: false }).waitFor()
      assert.equal(await violations(page).then(show), '', 'a refused project delete')
    })
  }
})
