import { expect, type Page } from '@playwright/test'

export const PASSWORD = 'correct horse battery'
let counter = 0
export const uniqueEmail = (name = 'person') => `${name}-${Date.now()}-${counter++}@example.com`

// Signs up through the API from the page's own context, so the page is signed in.
export const signUp = async (page: Page, email = uniqueEmail(), baseURL = '') => {
	const response = await page.request.post(`${baseURL}/api/auth/sign-up`, { data: { email, password: PASSWORD } })
	expect(response.status()).toBe(201)
	return email
}

// The list is shared, so each test starts by emptying it.
export const deleteAllTodos = async (page: Page) => {
	const todos: { id: number }[] = await (await page.request.get('/api/todos')).json()
	for (const { id } of todos) await page.request.delete(`/api/todos/${id}`)
}

export const newTitle = (page: Page) => page.getByRole('textbox', { name: 'New todo title' })
export const addButton = (page: Page) => page.getByRole('button', { name: 'Add' })
export const items = (page: Page) => page.getByRole('list', { name: 'Todos' }).getByRole('listitem')
// The row whose title is exactly `title` (not merely containing it).
export const item = (page: Page, title: string) =>
	items(page).filter({ has: page.getByText(title, { exact: true }) })
// The titles as displayed. toHaveText on this is an exact match: with an array,
// the titles must be exactly those, in that order, and no others.
export const shownTitles = (page: Page) => items(page).locator('.title')
export const filter = (page: Page, name: 'All' | 'Open' | 'Done') =>
	page.getByRole('navigation', { name: 'Filter todos' }).getByRole('button', { name: new RegExp(`^${name}\\b`) })

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const add = async (page: Page, ...titles: string[]) => {
	for (const title of titles) {
		await newTitle(page).fill(title)
		await addButton(page).click()
		await expect(items(page).first()).toHaveText(new RegExp(escape(title.trim())))
	}
}

// Holds requests with the given method until release(), so a test can look at
// the page before the server has replied.
export const holdRequests = async (page: Page, method: string) => {
	let release!: () => void
	const held = new Promise<void>((resolve) => (release = resolve))
	await page.route('**/api/todos**', async (route) => {
		if (route.request().method() === method) await held
		await route.continue()
	})
	return release
}

// Change 06: a task's actions are in its "Task actions" menu.
export const actionsButton = (page: Page, title: string) => item(page, title).getByRole('button', { name: 'Task actions' })
export const chooseAction = async (page: Page, title: string, action: 'Rename' | 'Delete') => {
	await actionsButton(page, title).click()
	await page.getByRole('menuitem', { name: action }).click()
}
// Moves a task through its menu's "Move to" (to a project, or "My tasks").
export const moveTo = async (page: Page, title: string, where: string) => {
	await actionsButton(page, title).click()
	await page.getByRole('menuitem', { name: 'Move to' }).click()
	await page.getByRole('menuitem', { name: where, exact: true }).click()
}
export const priorityBadge = (page: Page, title: string) => item(page, title).getByRole('button', { name: /^Priority: / })
// The sidebar's entries: "My tasks", "All tasks", "Projects" and each project.
export const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Sidebar' })
export const openView = (page: Page, name: string) => sidebar(page).getByRole('link', { name, exact: true }).click()
export const viewHeading = (page: Page) => page.getByRole('heading', { level: 2 }).first()
// Opens a task's menu with Enter from its focused Task actions button, and waits
// until the menu has finished opening (its animation), as a person would see it.
export const openActionsByKeyboard = async (page: Page) => {
	await page.keyboard.press('Enter')
	const menu = page.getByRole('menu')
	await menu.evaluate((element) => Promise.allSettled(element.getAnimations({ subtree: true }).map(({ finished }) => finished)))
	await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused()
}

// Change 06: who is signed in, and Sign out, are in the account menu.
export const accountButton = (page: Page) => page.getByRole('button', { name: 'Account', exact: true })
export const accountEmail = async (page: Page) => {
	await accountButton(page).click()
	const email = await page.getByRole('menu').locator('.account-email').textContent()
	await page.keyboard.press('Escape')
	return email
}
export const signOut = async (page: Page) => {
	await accountButton(page).click()
	await page.getByRole('menuitem', { name: 'Sign out' }).click()
}
// Change 06 (feedback round): a project's Rename and Delete are in its "Project actions" menu.
export const projectAction = async (page: Page, action: 'Rename project' | 'Delete project') => {
	await page.getByRole('button', { name: 'Project actions' }).click()
	await page.getByRole('menuitem', { name: action }).click()
}
// Focus is judged once the page has settled: menus closed, animations over.
export const expectFocusSettled = async (page: Page, target: ReturnType<Page['getByRole']>) => {
	await expect(target).toBeFocused()
	await page.waitForTimeout(400)
	await expect(target).toBeFocused()
}
