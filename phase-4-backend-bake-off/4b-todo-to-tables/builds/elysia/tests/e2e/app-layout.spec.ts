import { expect, type Page, test } from '@playwright/test'
import {
	accountButton,
	actionsButton,
	add,
	chooseAction,
	deleteAllTodos,
	expectFocusSettled,
	filter,
	item,
	moveTo,
	openActionsByKeyboard,
	newTitle,
	openView,
	PASSWORD,
	priorityBadge,
	shownTitles,
	sidebar,
	signOut,
	signUp,
	uniqueEmail,
	viewHeading
} from './ui'

type Todo = { id: number; title: string; projectId: number | null; priority: string; done: boolean }

const createProject = async (page: Page, name: string): Promise<number> =>
	(await (await page.request.post('/api/projects', { data: { name } })).json()).id
const createTodo = async (page: Page, data: Record<string, unknown>): Promise<Todo> => {
	const todo = await (await page.request.post('/api/todos', { data })).json()
	if (data.done) await page.request.patch(`/api/todos/${todo.id}`, { data: { done: true } })
	return todo
}
const todoNamed = async (page: Page, title: string): Promise<Todo> =>
	((await (await page.request.get('/api/todos')).json()) as Todo[]).find((todo) => todo.title === title)!
const deleteAllProjects = async (page: Page) => {
	const projects: { id: number }[] = await (await page.request.get('/api/projects')).json()
	for (const { id } of projects) await page.request.delete(`/api/projects/${id}`)
}
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Starred projects' }).getByRole('link')
// The sidebar's entries, in order, as a screen reader names them.
const sidebarEntries = (page: Page) => sidebar(page).getByRole('link')
// The views and projects come first; change 07 lists tables (and New table) after them.
const viewsAndProjects = async (page: Page, count: number) => (await sidebarEntries(page).allTextContents()).slice(0, count)

test.beforeEach(async ({ page }) => {
	await signUp(page)
	await deleteAllTodos(page)
	await deleteAllProjects(page)
	await page.goto('/')
})

test.describe('Requirement: The app shell', () => {
	test('Scenario: See the shell', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createProject(page, 'Errands')
		await createTodo(page, { title: 'Buy milk', projectId: home })
		await createTodo(page, { title: 'Fix the tap', projectId: home })
		await createTodo(page, { title: 'Water the plants', projectId: home, done: true })
		await createTodo(page, { title: 'Book dentist' })
		await page.reload()

		await page.request.put(`/api/projects/${home}/star`)
		await page.reload()

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Todos')
		await expect(accountButton(page)).toHaveText('PE')
		// Placement: the sidebar runs the full height with the app name at its top; the
		// top bar sits beside it; the tabs are at the top of the body, then the title, filters, add box, list.
		const box = async (locator: ReturnType<Page['getByRole']>) => (await locator.boundingBox())!
		const viewport = page.viewportSize()!
		const bar = await box(sidebar(page).locator('xpath=ancestor::aside'))
		expect([bar.y, bar.height]).toEqual([0, viewport.height])
		const appName = await box(page.getByRole('heading', { level: 1 }))
		expect(appName.x + appName.width).toBeLessThanOrEqual(bar.x + bar.width)
		expect(appName.y).toBeLessThan((await box(sidebarEntries(page).first())).y)
		const account = await box(accountButton(page))
		expect(account.x).toBeGreaterThanOrEqual(bar.x + bar.width)
		const tabStrip = await box(page.getByRole('navigation', { name: 'Starred projects' }))
		expect(tabStrip.x).toBeGreaterThanOrEqual(bar.x + bar.width)
		expect(tabStrip.y).toBeGreaterThan(account.y + account.height)
		const title = await box(viewHeading(page))
		const chips = await box(page.getByRole('navigation', { name: 'Filter todos' }))
		const addBox = await box(newTitle(page))
		const list = await box(page.getByRole('list', { name: 'Todos' }))
		expect(tabStrip.y + tabStrip.height).toBeLessThanOrEqual(title.y)
		// The filters sit with the title (on its row at this width), before the add box.
		expect(chips.y).toBeLessThan(title.y + title.height)
		expect(chips.x).toBeGreaterThan(title.x)
		expect(chips.y + chips.height).toBeLessThanOrEqual(addBox.y)
		expect(addBox.y).toBeLessThan(list.y)
		await expect(sidebarEntries(page).first()).toBeVisible()
		expect((await viewsAndProjects(page, 5)).map((text) => text.replace(/\d+ open$|\d+ projects$|\d+$/, '').trim())).toEqual([
			'My tasks',
			'All tasks',
			'Projects',
			'Errands',
			'Home'
		])
		const names = await sidebarEntries(page).evaluateAll((links) => links.map((link) => link.getAttribute('href')))
		expect(names.slice(0, 5)).toEqual(['/my-tasks', '/', '/projects', expect.stringMatching(/^\/projects\/\d+$/), `/projects/${home}`])
		for (const [name, open] of [
			['My tasks', '1 open'],
			['All tasks', '3 open'],
			['Errands', '0 open'],
			['Home', '2 open']
		]) {
			const entry = sidebar(page).getByRole('link', { name, exact: true })
			await expect(entry).toHaveAccessibleName(name)
			await expect(entry).toHaveAccessibleDescription(open)
		}
	})
})

test.describe('Requirement: My tasks and All tasks', () => {
	test('Scenario: Add a personal task', async ({ page }) => {
		await createProject(page, 'Errands')
		await page.reload()
		await openView(page, 'My tasks')
		await expect(viewHeading(page)).toHaveText('My tasks')

		await add(page, 'Book dentist')

		expect((await todoNamed(page, 'Book dentist')).projectId).toBeNull()
		await expect(shownTitles(page)).toHaveText(['Book dentist'])
		await openView(page, 'All tasks')
		await expect(item(page, 'Book dentist').locator('.where')).toHaveText('My tasks')
	})

	test('Scenario: Add inside a project', async ({ page }) => {
		const errands = await createProject(page, 'Errands')
		await page.reload()
		await openView(page, 'Errands')

		await add(page, 'Buy milk')

		expect((await todoNamed(page, 'Buy milk')).projectId).toBe(errands)
		await openView(page, 'All tasks')
		await expect(item(page, 'Buy milk').locator('.where')).toHaveText('Errands')
		await openView(page, 'My tasks')
		await expect(shownTitles(page)).toHaveText([])
	})

	test('Requirement: My tasks and All tasks — adding in All tasks gives no project', async ({ page }) => {
		await createProject(page, 'Errands')
		await page.reload()
		await expect(viewHeading(page)).toHaveText('All tasks')

		await add(page, 'Call Sam')

		expect((await todoNamed(page, 'Call Sam')).projectId).toBeNull()
		await expect(item(page, 'Call Sam').locator('.where')).toHaveText('My tasks')
	})
})

test.describe('Requirement: Projects page', () => {
	test('Scenario: Create a project', async ({ page }) => {
		await openView(page, 'Projects')
		await expect(viewHeading(page)).toHaveText('Projects')

		await page.getByRole('button', { name: 'New project' }).click()
		await page.getByRole('textbox', { name: 'New project name' }).fill('Garden')
		await page.keyboard.press('Enter')

		const onPage = page.getByRole('list', { name: 'Every project' }).getByRole('link', { name: 'Garden', exact: true })
		await expect(onPage).toBeVisible()
		await expect(onPage).toHaveAccessibleDescription('0 open · 0 done')
		await expect(sidebar(page).getByRole('link', { name: 'Garden', exact: true })).toBeVisible()
		await page.reload()
		await expect(onPage).toBeVisible()
	})

	test('Requirement: Projects page — open and done counts, and choosing a project shows its tasks', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createTodo(page, { title: 'Call the plumber', projectId: home })
		await createTodo(page, { title: 'Sort old photos', projectId: home })
		await createTodo(page, { title: 'Pay electricity bill', projectId: home, done: true })
		await createTodo(page, { title: 'Book dentist' })
		await page.reload()
		await openView(page, 'Projects')

		const home_ = page.getByRole('list', { name: 'Every project' }).getByRole('link', { name: 'Home', exact: true })
		await expect(home_).toHaveAccessibleDescription('2 open · 1 done')
		await home_.click()

		await expect(viewHeading(page)).toHaveText('Home')
		await expect(shownTitles(page)).toHaveText(['Pay electricity bill', 'Sort old photos', 'Call the plumber'])
		await expect(page).toHaveURL(new RegExp(`/projects/${home}$`))
	})
})

test.describe('Requirement: Star projects as tabs', () => {
	test('Scenario: Pin a project', async ({ page }) => {
		const email = uniqueEmail('pat')
		await signUp(page, email)
		await createProject(page, 'Home')
		await createProject(page, 'Errands')
		await page.goto('/')

		await sidebar(page).getByRole('button', { name: 'Star Home' }).click()

		await expect(tabs(page)).toHaveText(['Home'])
		await expect(sidebar(page).getByRole('button', { name: 'Unstar Home' })).toBeVisible()
		await signOut(page)
		await page.getByRole('textbox', { name: 'Email' }).fill(email)
		await page.getByLabel('Password').fill(PASSWORD)
		await page.getByRole('button', { name: 'Sign in' }).click()
		await expect(tabs(page)).toHaveText(['Home'])

		await tabs(page).click()
		await expect(viewHeading(page)).toHaveText('Home')
	})

	test("Scenario: Someone else's stars", async ({ page, browser }) => {
		const errands = await createProject(page, 'Errands')
		const sam = await browser.newPage()
		await signUp(sam, uniqueEmail('sam'))
		expect((await sam.request.put(`/api/projects/${errands}/star`)).status()).toBe(204)
		await sam.close()

		await page.reload()

		await expect(sidebar(page).getByRole('link', { name: 'Errands', exact: true })).toBeVisible()
		await expect(page.getByRole('navigation', { name: 'Starred projects' })).toHaveCount(0)
		await expect(sidebar(page).getByRole('button', { name: 'Star Errands' })).toBeVisible()
	})

	test('Requirement: Star projects as tabs — tabs in the order I starred them; closing one unstars it only', async ({ page }) => {
		for (const name of ['Home', 'Errands', 'Garden']) await createProject(page, name)
		await createTodo(page, { title: 'Buy milk', projectId: (await (await page.request.get('/api/projects')).json())[0].id })
		await page.reload()

		for (const name of ['Garden', 'Home', 'Errands']) await sidebar(page).getByRole('button', { name: `Star ${name}` }).click()
		await expect(tabs(page)).toHaveText(['Garden', 'Home', 'Errands'])

		await page.getByRole('navigation', { name: 'Starred projects' }).getByRole('button', { name: 'Unstar Home' }).click()

		await expect(tabs(page)).toHaveText(['Garden', 'Errands'])
		await expect(sidebar(page).getByRole('link', { name: 'Home', exact: true })).toBeVisible()
		// Closed from the keyboard: focus goes to the next tab, then (none left) the new todo field.
		const tabStrip = page.getByRole('navigation', { name: 'Starred projects' })
		await tabStrip.getByRole('button', { name: 'Unstar Garden' }).focus()
		await page.keyboard.press('Enter')
		await expectFocusSettled(page, tabStrip.getByRole('link', { name: 'Errands' }))
		await tabStrip.getByRole('button', { name: 'Unstar Errands' }).focus()
		await page.keyboard.press('Enter')
		await expectFocusSettled(page, newTitle(page))
		for (const name of ['Garden', 'Errands']) await sidebar(page).getByRole('button', { name: `Star ${name}` }).click()
		await page.reload()
		await expect(tabs(page)).toHaveText(['Garden', 'Errands'])
	})
})

test.describe('Requirement: Filters above every list', () => {
	test('Scenario: Filter a project', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createTodo(page, { title: 'Call the plumber', projectId: home })
		await createTodo(page, { title: 'Pay electricity bill', projectId: home, done: true })
		await createTodo(page, { title: 'Sort old photos', projectId: home })
		await createTodo(page, { title: 'Book dentist' })
		await page.reload()
		await openView(page, 'Home')

		await filter(page, 'Open').click()

		await expect(shownTitles(page)).toHaveText(['Sort old photos', 'Call the plumber'])
		await expect(filter(page, 'All')).toHaveAccessibleName('All 3')
		await expect(filter(page, 'Open')).toHaveAccessibleName('Open 2')
		await expect(filter(page, 'Done')).toHaveAccessibleName('Done 1')
		await openView(page, 'My tasks')
		await expect(filter(page, 'All')).toHaveAttribute('aria-pressed', 'true')
		await expect(filter(page, 'All')).toHaveAccessibleName('All 1')
	})
})

test.describe('Requirement: Priority at a glance', () => {
	test('Scenario: Change priority in one click', async ({ page }) => {
		await add(page, 'Buy milk')
		const row = item(page, 'Buy milk')
		await expect(priorityBadge(page, 'Buy milk')).toHaveAccessibleName('Priority: Normal')
		await expect(row).not.toHaveAttribute('data-stands-out')

		await priorityBadge(page, 'Buy milk').click()

		await expect(priorityBadge(page, 'Buy milk')).toHaveAccessibleName('Priority: High')
		await expect(priorityBadge(page, 'Buy milk')).toHaveText('High')
		await expect(row).toHaveAttribute('data-stands-out', 'true')
		expect(await row.evaluate((element) => getComputedStyle(element).boxShadow)).toMatch(/inset/)
		await expect(page.getByRole('status')).toHaveText('Saved “Buy milk”')
		expect((await todoNamed(page, 'Buy milk')).priority).toBe('high')
	})

	test('Requirement: Priority at a glance — the badge cycles Low, Normal, High; done tasks look done', async ({ page }) => {
		await add(page, 'Buy milk')

		const seen: string[] = []
		for (let press = 0; press < 3; press++) {
			await priorityBadge(page, 'Buy milk').click()
			seen.push((await priorityBadge(page, 'Buy milk').getAttribute('aria-label'))!)
		}
		expect(seen).toEqual(['Priority: High', 'Priority: Low', 'Priority: Normal'])
		await expect(priorityBadge(page, 'Buy milk').locator('svg')).toHaveCount(1)

		await priorityBadge(page, 'Buy milk').click()
		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).check()
		const title = item(page, 'Buy milk').locator('.title')
		expect(await title.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe('line-through')
		// Done high-priority tasks no longer stand out.
		await expect(item(page, 'Buy milk')).not.toHaveAttribute('data-stands-out')
	})
})

test.describe('Requirement: Move tasks easily', () => {
	test('Scenario: Move by dragging', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createTodo(page, { title: 'Buy milk', priority: 'high', done: true })
		await page.reload()
		const before = await todoNamed(page, 'Buy milk')

		await item(page, 'Buy milk').dragTo(sidebar(page).getByRole('link', { name: 'Home', exact: true }))

		await expect(page.getByRole('status')).toHaveText('Moved “Buy milk” to Home')
		const after = await todoNamed(page, 'Buy milk')
		expect({ title: after.title, priority: after.priority, done: after.done, projectId: after.projectId }).toEqual({
			title: before.title,
			priority: 'high',
			done: true,
			projectId: home
		})
		await openView(page, 'Home')
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
	})

	test('Requirement: Move tasks easily — by keyboard, from the actions menu', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createTodo(page, { title: 'Buy milk' })
		await page.reload()

		await actionsButton(page, 'Buy milk').focus()
		await openActionsByKeyboard(page)
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Priority' })).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Move to' })).toBeFocused()
		// It is in My tasks already, so the choices start at the projects.
		await page.keyboard.press('ArrowRight')
		await expect(page.getByRole('menuitem', { name: 'Home', exact: true })).toBeFocused()
		await page.keyboard.press('Enter')

		await expect(page.getByRole('status')).toHaveText('Moved “Buy milk” to Home')
		expect((await todoNamed(page, 'Buy milk')).projectId).toBe(home)
		// Still in All tasks: focus is back on its Task actions button.
		await expectFocusSettled(page, actionsButton(page, 'Buy milk'))
	})

	test('Requirement: Move tasks easily — focus stays useful when moved tasks leave the view', async ({ page }) => {
		await createProject(page, 'Home')
		await createTodo(page, { title: 'Buy bread' })
		await createTodo(page, { title: 'Buy milk' })
		await page.reload()
		await openView(page, 'My tasks')

		// One task by keyboard: focus goes to the next task.
		await actionsButton(page, 'Buy milk').focus()
		await openActionsByKeyboard(page)
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Priority' })).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Move to' })).toBeFocused()
		await page.keyboard.press('ArrowRight')
		await expect(page.getByRole('menuitem', { name: 'Home', exact: true })).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(shownTitles(page)).toHaveText(['Buy bread'])
		await expectFocusSettled(page, item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' }))

		// Several, with Move selected to: none left, so the new todo field.
		await page.keyboard.press('Shift+Tab')
		await expect(item(page, 'Buy bread').getByRole('checkbox', { name: 'Select' })).toBeFocused()
		await page.keyboard.press('Space')
		const moveSelected = page.getByRole('button', { name: 'Move selected to' })
		await moveSelected.focus()
		await page.keyboard.press('Enter')
		await expect(page.getByRole('menuitem', { name: 'My tasks', exact: true })).toBeFocused()
		await page.keyboard.press('ArrowDown')
		await expect(page.getByRole('menuitem', { name: 'Home', exact: true })).toBeFocused()
		await page.keyboard.press('Enter')
		await expect(shownTitles(page)).toHaveText([])
		await expectFocusSettled(page, newTitle(page))
	})

	test('Scenario: Move several', async ({ page }) => {
		const errands = await createProject(page, 'Errands')
		await createTodo(page, { title: 'Renew passport', projectId: errands })
		await createTodo(page, { title: 'Buy milk', projectId: errands })
		await createTodo(page, { title: 'Buy stamps', projectId: errands })
		await page.reload()
		await openView(page, 'Errands')

		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Select' }).check()
		await item(page, 'Renew passport').getByRole('checkbox', { name: 'Select' }).check()
		await expect(page.getByText('2 selected', { exact: true })).toBeVisible()
		await page.getByRole('button', { name: 'Move selected to' }).click()
		await page.getByRole('menuitem', { name: 'My tasks', exact: true }).click()

		await expect(page.getByRole('status')).toHaveText('Moved 2 tasks to My tasks')
		await expect(shownTitles(page)).toHaveText(['Buy stamps'])
		expect((await todoNamed(page, 'Buy milk')).projectId).toBeNull()
		expect((await todoNamed(page, 'Renew passport')).projectId).toBeNull()
		await openView(page, 'My tasks')
		await expect(shownTitles(page)).toHaveText(['Buy milk', 'Renew passport'])
	})
})

test.describe('Requirement: A calm task row', () => {
	test('Scenario: Select several', async ({ page }) => {
		await add(page, 'Buy bread', 'Buy milk', 'Renew passport')
		const box = (title: string) => item(page, title).getByRole('checkbox', { name: 'Select' })
		const opacity = (title: string) => box(title).evaluate((element) => getComputedStyle(element).opacity)
		const shown = async () => Promise.all(['Renew passport', 'Buy milk', 'Buy bread'].map(opacity))
		// Nothing hovered or selected: only the round done check shows.
		await page.mouse.move(0, 0)
		await newTitle(page).focus()
		await expect.poll(shown).toEqual(['0', '0', '0'])
		// Round: its corner radius is at least half its width.
		expect(
			await item(page, 'Buy milk')
				.getByRole('checkbox', { name: 'Done' })
				.evaluate((element) => parseFloat(getComputedStyle(element).borderRadius) >= element.getBoundingClientRect().width / 2)
		).toBe(true)

		await item(page, 'Buy milk').hover()
		await expect.poll(() => opacity('Buy milk')).toBe('1')
		await box('Buy milk').check()
		await page.mouse.move(0, 0)
		await newTitle(page).focus()

		await expect.poll(shown).toEqual(['1', '1', '1'])
		await page.getByRole('button', { name: 'Clear' }).click()
		await page.mouse.move(0, 0)
		await newTitle(page).focus()
		await expect.poll(shown).toEqual(['0', '0', '0'])
	})

	test('Requirement: A calm task row — the selection box shows when a keyboard reaches it', async ({ page }) => {
		await add(page, 'Buy milk')
		await page.mouse.move(0, 0)

		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).focus()
		await page.keyboard.press('Shift+Tab')

		const select = item(page, 'Buy milk').getByRole('checkbox', { name: 'Select' })
		await expect(select).toBeFocused()
		await expect.poll(() => select.evaluate((element) => getComputedStyle(element).opacity)).toBe('1')
		await page.keyboard.press('Space')
		await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
	})
})

test.describe('Requirement: Account menu and theme', () => {
	test('Scenario: Switch to dark', async ({ page, browser }) => {
		const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
		const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'))
		expect(await isDark()).toBe(false)
		const light = await background()

		await accountButton(page).click()
		await expect(page.getByRole('menu').locator('.account-email')).toHaveText(/@example\.com$/)
		await expect(page.getByRole('menuitemradio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true')
		await page.getByRole('menuitemradio', { name: 'Dark' }).click()

		// At once, while the menu is still open.
		expect(await isDark()).toBe(true)
		await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')
		expect(await background()).not.toBe(light)
		await page.keyboard.press('Escape')

		// Remembered: the server renders the page dark, so it is dark before any script runs.
		const html = await (await page.request.get('/')).text()
		expect(html).toContain('<html lang="en" class="dark" style="color-scheme: dark">')
		await page.reload()
		expect(await isDark()).toBe(true)
		await page.goto('/projects')
		expect(await isDark()).toBe(true)

		// Another browser starts light.
		const other = await browser.newContext({ baseURL: process.env.E2E_BASE_URL })
		const fresh = await other.newPage()
		await fresh.goto('/')
		expect(await fresh.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false)
		expect((await (await fresh.request.get('/')).text())).toContain('<html lang="en">')
		await other.close()
	})

	test('Requirement: Account menu and theme — the avatar shows initials from the email', async ({ page }) => {
		await signUp(page, `real-owner-${Date.now()}@example.com`)
		await page.reload()

		await expect(accountButton(page)).toHaveText('RO')
		await accountButton(page).click()
		await page.getByRole('menuitem', { name: 'Sign out' }).click()
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in')
	})
})

test.describe('Requirement: Task actions in one place', () => {
	test('Scenario: Use the actions menu', async ({ page }) => {
		await add(page, 'Buy bread', 'Buy milk')

		await actionsButton(page, 'Buy milk').click()
		await expect(page.getByRole('menuitem')).toHaveText(['Rename', 'Priority', 'Move to', 'Delete'])
		await page.getByRole('menuitem', { name: 'Delete' }).click()

		await expect(shownTitles(page)).toHaveText(['Buy bread'])
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy bread'])
	})

	test('Requirement: Task actions in one place — rename and priority from the menu, and double-click', async ({ page }) => {
		await add(page, 'Buy milk')

		await chooseAction(page, 'Buy milk', 'Rename')
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
		await page.keyboard.press('Enter')
		await actionsButton(page, 'Buy oat milk').click()
		await page.getByRole('menuitem', { name: 'Priority' }).click()
		await page.getByRole('menuitemradio', { name: 'Low' }).click()
		await expect(priorityBadge(page, 'Buy oat milk')).toHaveAccessibleName('Priority: Low')
		await item(page, 'Buy oat milk').locator('.title').dblclick()
		await expect(page.getByRole('textbox', { name: 'Todo title', exact: true })).toBeFocused()
	})
})

test.describe('Requirement: Works on a phone', () => {
	test('Scenario: Phone width', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 })
		const home = await createProject(page, 'Home')
		await page.request.put(`/api/projects/${home}/star`)
		await createProject(page, 'Errands')
		await createTodo(page, { title: 'Buy milk' })
		await page.reload()

		// The sidebar is folded away; the tabs stay in the top bar.
		await expect(sidebar(page)).toHaveCount(0)
		await expect(tabs(page)).toHaveText(['Home'])
		await expect(tabs(page)).toBeInViewport()

		await page.getByRole('button', { name: 'Open menu' }).click()
		await expect(sidebarEntries(page).first()).toBeVisible()
		expect((await viewsAndProjects(page, 5)).map((text) => text.replace(/\d+ open$|\d+ projects$|\d+$/, '').trim())).toEqual([
			'My tasks',
			'All tasks',
			'Projects',
			'Errands',
			'Home'
		])
		await sidebar(page).getByRole('link', { name: 'Errands', exact: true }).click()
		await expect(sidebar(page)).toHaveCount(0)
		await expect(viewHeading(page)).toHaveText('Errands')
		await add(page, 'Buy stamps')

		await tabs(page).click()
		await expect(viewHeading(page)).toHaveText('Home')
		await page.getByRole('button', { name: 'Open menu' }).click()
		await sidebar(page).getByRole('link', { name: 'All tasks', exact: true }).click()
		await moveTo(page, 'Buy milk', 'Home')
		await expect(item(page, 'Buy milk').locator('.where')).toHaveText('Home')
		await priorityBadge(page, 'Buy stamps').click()
		await expect(priorityBadge(page, 'Buy stamps')).toHaveAccessibleName('Priority: High')
		await page.getByRole('button', { name: 'Open menu' }).click()
		await sidebar(page).getByRole('link', { name: 'Projects', exact: true }).click()
		await expect(page.getByRole('button', { name: 'New project' })).toBeInViewport()
		expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
		await expect(newTitle(page)).toHaveCount(0)
	})
})
