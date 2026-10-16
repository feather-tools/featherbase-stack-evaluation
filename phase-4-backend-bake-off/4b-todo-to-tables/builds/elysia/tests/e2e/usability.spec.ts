import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { runSql } from './server'
import { add, addButton, deleteAllTodos, filter, item, items, newTitle, shownTitles, signUp, actionsButton, chooseAction, openActionsByKeyboard, openView, priorityBadge } from './ui'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Todo title', exact: true })
const status = (page: Page) => page.getByRole('status')

// Presses Tab (only Tab) until `target` has focus, as a keyboard user would.
const tabTo = async (page: Page, target: Locator) => {
	for (let presses = 0; presses < 80; presses++) {
		if (await target.evaluate((element) => element === document.activeElement)) return
		await page.keyboard.press('Tab')
	}
	throw new Error('Tab never reached the target')
}

// The focused element: enabled, not the page itself, and visibly outlined.
const expectUsefulFocus = async (page: Page) => {
	const focused = await page.evaluate(() => {
		const element = document.activeElement as HTMLElement | null
		if (!element || element === document.body) return null
		const style = getComputedStyle(element)
		return {
			disabled: (element as HTMLButtonElement).disabled === true,
			outline: `${style.outlineStyle} ${style.outlineWidth}`
		}
	})
	expect(focused).not.toBeNull()
	expect(focused!.disabled).toBe(false)
	expect(focused!.outline).toBe('solid 3px')
}

const todosViaApi = async (page: Page) =>
	((await (await page.request.get('/api/todos')).json()) as { title: string }[]).map(({ title }) => title)

// Every place that would announce `text` to a screen reader.
const announcements = (page: Page, text: string) =>
	page.locator('[role="alert"], [role="status"], [aria-live]').filter({ hasText: text })

test.beforeEach(async ({ page }) => {
	await signUp(page)
	await deleteAllTodos(page)
	await page.goto('/')
})

test.describe('Requirement: Everything by keyboard', () => {
	test('Scenario: Work without a mouse', async ({ page }) => {
		// Adding: focus starts in, and stays in, the new todo field.
		await expect(newTitle(page)).toBeFocused()
		for (const title of ['Buy milk', 'Buy bread', 'Buy eggs']) {
			await page.keyboard.type(title)
			await page.keyboard.press('Enter')
			await expect(shownTitles(page).first()).toHaveText(title)
			await expect(newTitle(page)).toBeFocused()
		}

		// Renaming (change 06: from the Task actions menu): focus returns to that todo's Task actions button.
		await tabTo(page, actionsButton(page, 'Buy bread'))
		await expectUsefulFocus(page)
		await openActionsByKeyboard(page)
		await page.keyboard.press('Enter')
		await expect(editor(page)).toBeFocused()
		await page.keyboard.press('ControlOrMeta+a')
		await page.keyboard.type('Buy rye bread')
		await page.keyboard.press('Enter')
		await expect(actionsButton(page, 'Buy rye bread')).toBeFocused()
		await expectUsefulFocus(page)

		// Cancelling a rename: nothing changes, focus returns to Task actions.
		await tabTo(page, actionsButton(page, 'Buy milk'))
		await openActionsByKeyboard(page)
		await page.keyboard.press('Enter')
		await page.keyboard.type(' and cheese')
		await page.keyboard.press('Escape')
		await expect(actionsButton(page, 'Buy milk')).toBeFocused()

		// Deleting (the menu's last item): focus moves to the next todo, which Space then ticks.
		await tabTo(page, actionsButton(page, 'Buy eggs'))
		await openActionsByKeyboard(page)
		await page.keyboard.press('End')
		await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(item(page, 'Buy eggs')).toHaveCount(0)
		await expect(item(page, 'Buy rye bread').getByRole('checkbox', { name: 'Done' })).toBeFocused()
		await expectUsefulFocus(page)
		await page.keyboard.press('Space')
		await expect(item(page, 'Buy rye bread').getByRole('checkbox', { name: 'Done' })).toBeChecked()

		// Each action happened once.
		expect(await todosViaApi(page)).toEqual(['Buy rye bread', 'Buy milk'])
		await page.keyboard.press('Tab')
		await expectUsefulFocus(page)
	})

	test('Requirement: Everything by keyboard — deleting the last todo returns to the new todo field', async ({ page }) => {
		await add(page, 'Buy milk')

		await actionsButton(page, 'Buy milk').focus()
		await openActionsByKeyboard(page)
		await page.keyboard.press('End')
		await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeFocused()
		await page.keyboard.press('Enter')

		await expect(items(page)).toHaveCount(0)
		await expect(newTitle(page)).toBeFocused()
	})

	test('Requirement: Everything by keyboard — after Add is chosen, focus returns to the field', async ({ page }) => {
		await newTitle(page).fill('Buy milk')
		await addButton(page).focus()
		await page.keyboard.press('Enter')

		await expect(shownTitles(page)).toHaveText(['Buy milk'])
		await expect(newTitle(page)).toBeFocused()
	})

	test('Requirement: Everything by keyboard — retrying and resolving a conflict', async ({ page, browser }) => {
		await add(page, 'Buy milk')

		// Retrying after a failed save.
		await page.route('**/api/todos/*', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.continue()))
		await actionsButton(page, 'Buy milk').focus()
		await openActionsByKeyboard(page)
		await page.keyboard.press('Enter')
		await page.keyboard.press('ControlOrMeta+a')
		await page.keyboard.type('Buy oat milk')
		await page.keyboard.press('Enter')
		await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
		await page.unroute('**/api/todos/*')
		await page.keyboard.press('Enter')
		await expect(actionsButton(page, 'Buy oat milk')).toBeFocused()

		// Resolving a conflict.
		await openActionsByKeyboard(page)
		await page.keyboard.press('Enter')
		await page.keyboard.press('ControlOrMeta+a')
		await page.keyboard.type('Buy soy milk')
		const sam = await browser.newPage()
		await signUp(sam)
		const [milk] = await (await sam.request.get('/api/todos')).json()
		await sam.request.patch(`/api/todos/${milk.id}`, { data: { title: 'Buy rice milk', version: milk.version } })
		await sam.close()
		await page.keyboard.press('Enter')
		await expect(page.getByRole('button', { name: 'Save mine anyway' })).toBeVisible()
		await expect(editor(page)).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(actionsButton(page, 'Buy soy milk')).toBeFocused()
	})
})

test.describe("Requirement: Feedback says what's happening now", () => {
	test('Scenario: A success, then a problem', async ({ page }) => {
		await add(page, 'Buy milk')
		await chooseAction(page, 'Buy milk', 'Rename')
		await editor(page).fill('Buy bread')
		await page.getByRole('button', { name: 'Save' }).click()
		await expect(status(page)).toHaveText('Saved “Buy bread”')

		await page.route('**/api/todos/*', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.continue()))
		await chooseAction(page, 'Buy bread', 'Rename')
		await editor(page).fill('Buy rye bread')
		await page.getByRole('button', { name: 'Save' }).click()

		const problem = "Not saved: couldn't reach the server. Your text is still here."
		await expect(page.getByRole('alert')).toHaveText(problem)
		await expect(editor(page)).toHaveAccessibleDescription(problem)
		await expect(editor(page)).toHaveAttribute('aria-invalid', 'true')
		await expect(status(page)).toHaveText('')
		await expect(page.getByText(/Saved/)).toHaveCount(0)
	})

	test("Requirement: Feedback says what's happening now — saving, then a problem adding", async ({ page }) => {
		let release!: () => void
		const held = new Promise<void>((resolve) => (release = resolve))
		await page.route('**/api/todos', async (route) => {
			if (route.request().method() === 'POST') await held
			await route.continue()
		})
		await newTitle(page).fill('Buy milk')
		await addButton(page).click()
		await expect(status(page)).toHaveText('Adding…')
		release()
		await expect(status(page)).toHaveText('Added “Buy milk”')

		await newTitle(page).fill('x'.repeat(201))
		await addButton(page).click()

		const problem = 'Not added: Title is too long: 201 characters, at most 200. Your text is still here.'
		await expect(page.getByRole('alert')).toHaveText(problem)
		await expect(newTitle(page)).toHaveAccessibleDescription(problem)
		await expect(status(page)).toHaveText('')
	})
})

test.describe('Requirement: Works on any screen', () => {
	const longTitle = 'W'.repeat(200)
	const longWords =
		'Remember to ask the landlord about the heating, the broken window latch in the bathroom, and whether the deposit can be returned before the end of next month'

	for (const width of [390, 320, 720, 1440]) {
		const name =
			width === 390
				? 'Scenario: A phone with long titles'
				: `Scenario: A phone with long titles — also at ${width} pixels${width === 720 ? ' (1440 at 200% zoom)' : ''}`
		test(name, async ({ page }) => {
			await page.setViewportSize({ width, height: 900 })
			const project = await (await page.request.post('/api/projects', { data: { name: 'P'.repeat(200) } })).json()
			await page.request.post('/api/todos', { data: { title: longTitle, projectId: project.id } })
			await page.request.post('/api/todos', { data: { title: longWords } })
			await page.request.post('/api/todos', { data: { title: 'Buy milk' } })
			await page.reload()

			// No sideways scrolling.
			const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
			expect(overflow).toBeLessThanOrEqual(0)

			// Every action on every row is on screen.
			for (const title of [longTitle, longWords, 'Buy milk']) {
				const row = item(page, title)
				for (const control of [
					// Change 06: the rest are in Task actions.
					row.getByRole('checkbox', { name: 'Select' }),
					row.getByRole('checkbox', { name: 'Done' }),
					row.getByRole('button', { name: /^Priority: / }),
					row.getByRole('button', { name: 'Task actions' })
				]) {
					await expect(control).toBeVisible()
					const box = (await control.boundingBox())!
					expect(box.x).toBeGreaterThanOrEqual(0)
					expect(box.x + box.width).toBeLessThanOrEqual(width)
				}
			}

			// …and works.
			await priorityBadge(page, longTitle).click()
			await item(page, longWords).getByRole('checkbox', { name: 'Done' }).check()
			await chooseAction(page, 'Buy milk', 'Rename')
			await editor(page).fill('Buy oat milk')
			await page.getByRole('button', { name: 'Save' }).click()
			await chooseAction(page, longTitle, 'Delete')
			await expect(shownTitles(page)).toHaveText(['Buy oat milk', longWords])
			await expect(item(page, longWords).getByRole('checkbox', { name: 'Done' })).toBeChecked()
			expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
		})
	}
})

test.describe('Requirement: Screen readers can follow', () => {
	test('Scenario: Hear an error', async ({ page }) => {
		await add(page, 'Buy milk')
		await chooseAction(page, 'Buy milk', 'Rename')
		await editor(page).fill('y'.repeat(201))
		await editor(page).press('Enter')

		const problem = 'Not saved: Title is too long: 201 characters, at most 200. Your text is still here to fix.'
		await expect(page.getByRole('alert')).toHaveText(problem)
		// Announced once: it is in exactly one live region.
		await expect(announcements(page, 'Title is too long')).toHaveCount(1)
		// Tied to the title field.
		await expect(editor(page)).toHaveAccessibleDescription(problem)
		await expect(editor(page)).toHaveAttribute('aria-invalid', 'true')
	})

	test('Requirement: Screen readers can follow — names and states', async ({ page }) => {
		await add(page, 'Buy milk')
		const row = item(page, 'Buy milk')

		await row.getByRole('checkbox', { name: 'Done' }).check()
		await filter(page, 'Done').click()

		await expect(row.getByRole('checkbox', { name: 'Done' })).toBeChecked()
		await expect(filter(page, 'Done')).toHaveAttribute('aria-pressed', 'true')
		await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'false')
		// Row controls say which todo they are for.
		await expect(row.getByRole('button', { name: 'Task actions' })).toHaveAccessibleDescription('Buy milk')
		await expect(status(page)).toHaveText('Saved “Buy milk”')
	})

	test('Requirement: Screen readers can follow — automated accessibility check', async ({ page, browser }) => {
		const check = async (target: Page, what: string) => {
			const { violations } = await new AxeBuilder({ page: target }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
			expect(violations.map(({ id, nodes }) => `${what}: ${id} (${nodes.length}) ${nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([])
		}

		// AxeBuilder needs a page from a context of its own.
		const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL })
		const signedOut = await context.newPage()
		await signedOut.goto('/')
		await expect(signedOut.getByRole('heading', { name: 'Sign in' })).toBeVisible()
		await check(signedOut, 'sign in')
		await context.close()

		await page.request.post('/api/projects', { data: { name: 'Errands' } })
		// A two-digit open count in the sidebar, whose small pill must still pass contrast.
		const busy = await (await page.request.post('/api/projects', { data: { name: 'Busy' } })).json()
		for (let n = 1; n <= 10; n++) await page.request.post('/api/todos', { data: { title: `Busy ${n}`, projectId: busy.id } })
		// A starred project, so its tab (and the tab's close button) is checked too.
		await page.request.put(`/api/projects/${busy.id}/star`)
		// Done tasks of every priority, so their muted badges are checked too.
		for (const priority of ['high', 'normal', 'low']) {
			const { id } = await (await page.request.post('/api/todos', { data: { title: `Done ${priority}`, priority } })).json()
			await page.request.patch(`/api/todos/${id}`, { data: { done: true } })
		}
		runSql(`insert into todos (title) values ('${'z'.repeat(210)}')`)
		await page.reload()
		await add(page, 'Buy milk')
		await openView(page, 'Errands')
		await check(page, 'list')

		await openView(page, 'All tasks')
		await chooseAction(page, 'Buy milk', 'Rename')
		await editor(page).fill('y'.repeat(201))
		await editor(page).press('Enter')
		await expect(page.getByRole('alert')).toBeVisible()
		await check(page, 'rename with an error')
	})
})
