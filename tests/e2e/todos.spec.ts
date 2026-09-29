import { expect, type Page, test } from '@playwright/test'
import { createTestDatabase, dropTestDatabase, startServer, stopServer } from './server'

// Each test starts from an empty shared list.
test.beforeEach(async ({ page, request }) => {
	const todos: { id: number }[] = await (await request.get('/api/todos')).json()
	for (const { id } of todos) await request.delete(`/api/todos/${id}`)
	await page.goto('/')
})

const newTitle = (page: Page) => page.getByRole('textbox', { name: 'New todo title' })
const addButton = (page: Page) => page.getByRole('button', { name: 'Add' })
const items = (page: Page) => page.getByRole('list').getByRole('listitem')
// The row whose title is exactly `title` (not merely containing it).
const item = (page: Page, title: string) =>
	items(page).filter({ has: page.getByText(title, { exact: true }) })
// The titles as displayed. toHaveText on this is an exact match: with an array,
// the titles must be exactly those, in that order, and no others.
const shownTitles = (page: Page) => items(page).locator('.title')
const filter = (page: Page, name: 'All' | 'Open' | 'Done') =>
	page.getByRole('button', { name: new RegExp(`^${name}\\b`) })

const add = async (page: Page, ...titles: string[]) => {
	for (const title of titles) {
		await newTitle(page).fill(title)
		await addButton(page).click()
		await expect(items(page).first()).toHaveText(new RegExp(escape(title.trim())))
	}
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Holds requests with the given method until release(), so a test can look at
// the page before the server has replied.
const holdRequests = async (page: Page, method: string) => {
	let release!: () => void
	const held = new Promise<void>((resolve) => (release = resolve))
	await page.route('**/api/todos**', async (route) => {
		if (route.request().method() === method) await held
		await route.continue()
	})
	return release
}

test.describe('Requirement: Add a todo', () => {
	test('Scenario: Add — choosing Add', async ({ page }) => {
		await add(page, 'Buy bread')
		await newTitle(page).fill('Buy milk')
		await addButton(page).click()

		await expect(items(page)).toHaveCount(2)
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
		await expect(newTitle(page)).toHaveValue('')
	})

	test('Scenario: Add — pressing Enter', async ({ page }) => {
		await newTitle(page).fill('Buy milk')
		await newTitle(page).press('Enter')

		await expect(items(page)).toHaveCount(1)
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
	})

	test('Scenario: Add — pressing Enter twice quickly adds it once', async ({ page }) => {
		const release = await holdRequests(page, 'POST')
		await newTitle(page).fill('Buy milk')
		await newTitle(page).press('Enter')
		await newTitle(page).press('Enter')
		release()

		await expect(items(page)).toHaveCount(1)
		await page.reload()
		await expect(items(page)).toHaveCount(1)
	})

	test('The list is shared: changes made elsewhere appear when I reload', async ({ page, request }) => {
		await add(page, 'Buy milk')
		const [milk]: { id: number }[] = await (await request.get('/api/todos')).json()

		await request.post('/api/todos', { data: { title: 'Added elsewhere' } })
		await request.patch(`/api/todos/${milk.id}`, { data: { title: 'Renamed elsewhere', done: true } })
		await page.reload()

		await expect(shownTitles(page)).toHaveText(['Added elsewhere', 'Renamed elsewhere'])
		await expect(item(page, 'Renamed elsewhere').getByRole('checkbox', { name: 'Done' })).toBeChecked()
	})

	test('Scenario: Blank title', async ({ page }) => {
		await newTitle(page).fill('   ')
		await newTitle(page).press('Enter')
		await expect(page.getByText('No todos yet')).toBeVisible()

		await add(page, 'Buy milk')
		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
		await editor.fill('   ')
		await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
		await editor.press('Enter')
		await page.getByRole('button', { name: 'Cancel' }).click()

		await page.reload()
		await expect(items(page)).toHaveCount(1)
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
	})

	test('Scenario: Add is unavailable while blank', async ({ page }) => {
		await expect(addButton(page)).toBeDisabled()
		await newTitle(page).fill('   ')
		await expect(addButton(page)).toBeDisabled()
		await newTitle(page).fill('Buy milk')
		await expect(addButton(page)).toBeEnabled()
	})

	test('Scenario: Order stays put', async ({ page }) => {
		await add(page, 'Buy milk', 'Buy bread', 'Buy eggs')

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
		await page.getByRole('button', { name: 'Save' }).click()
		await item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' }).check()

		await expect(shownTitles(page)).toHaveText(['Buy eggs', 'Buy bread', 'Buy oat milk'])
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy eggs', 'Buy bread', 'Buy oat milk'])
	})
})

test.describe('Requirement: Rename a todo', () => {
	test('Scenario: Rename with the button — choosing Save', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
		await page.getByRole('button', { name: 'Save' }).click()

		await expect(items(page)).toHaveCount(1)
		await expect(shownTitles(page).first()).toHaveText('Buy bread')
		await page.reload()
		await expect(shownTitles(page).first()).toHaveText('Buy bread')
	})

	test('Scenario: Rename with the button — pressing Enter', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
		await editor.fill('Buy bread')
		await editor.press('Enter')

		await expect(editor).toHaveCount(0)
		await expect(shownTitles(page).first()).toHaveText('Buy bread')
	})

	test('Scenario: Cancel a rename — choosing Cancel', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
		await page.getByRole('button', { name: 'Cancel' }).click()

		await expect(shownTitles(page).first()).toHaveText('Buy milk')
		await page.reload()
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
	})

	test('Scenario: Cancel a rename — pressing Escape', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
		await editor.fill('Buy bread')
		await editor.press('Escape')

		await expect(editor).toHaveCount(0)
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
		await page.reload()
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
	})

	test('Scenario: Cancel a rename — double-click, type, then Escape', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByText('Buy milk').dblclick()
		const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
		await expect(editor).toBeFocused()
		// Keys go to whatever has focus, as when a person types.
		await page.keyboard.type('222')
		await expect(editor).toHaveValue('Buy milk222')
		await page.keyboard.press('Escape')

		await expect(editor).toHaveCount(0)
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
		await page.reload()
		await expect(shownTitles(page).first()).toHaveText('Buy milk')
	})

	test('Scenario: Rename by double-clicking', async ({ page }) => {
		await add(page, 'Buy milk')

		await item(page, 'Buy milk').getByText('Buy milk').dblclick()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy bread')
		await page.getByRole('button', { name: 'Save' }).click()

		await expect(shownTitles(page).first()).toHaveText('Buy bread')
	})
})

test.describe('Requirement: Delete a todo', () => {
	test('Scenario: Delete', async ({ page }) => {
		await add(page, 'Buy bread', 'Buy milk')

		await item(page, 'Buy bread').getByRole('button', { name: 'Delete' }).click()

		await expect(items(page)).toHaveCount(1)
		await expect(item(page, 'Buy bread')).toHaveCount(0)
		await page.reload()
		await expect(item(page, 'Buy bread')).toHaveCount(0)
	})
})

test.describe('Requirement: Mark a todo done', () => {
	test('Scenario: Toggle done', async ({ page }) => {
		await add(page, 'Buy milk')
		const done = item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' })

		await done.check()
		await expect(done).toBeChecked()
		await page.reload()
		await expect(done).toBeChecked()

		await done.uncheck()
		await expect(done).not.toBeChecked()
		await page.reload()
		await expect(done).not.toBeChecked()
	})
})

test.describe('Requirement: Filter the list', () => {
	test('Scenario: Filter', async ({ page }) => {
		await add(page, 'Buy milk', 'Buy bread', 'Buy eggs')
		await item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' }).check()

		await filter(page, 'Done').click()
		await expect(items(page)).toHaveCount(1)
		await expect(shownTitles(page).first()).toHaveText('Buy bread')

		await filter(page, 'Open').click()
		await expect(shownTitles(page)).toHaveText(['Buy eggs', 'Buy milk'])

		await filter(page, 'All').click()
		await expect(items(page)).toHaveCount(3)
		await expect(filter(page, 'All')).toHaveAccessibleName('All 3')
	})

	test('Scenario: Counts follow my changes', async ({ page }) => {
		await add(page, 'One', 'Two', 'Three', 'Four', 'Five')
		await item(page, 'One').getByRole('checkbox', { name: 'Done' }).check()
		await item(page, 'Two').getByRole('checkbox', { name: 'Done' }).check()

		await filter(page, 'Done').click()
		await expect(filter(page, 'Done')).toHaveAccessibleName('Done 2')
		await expect(filter(page, 'Open')).toHaveAccessibleName('Open 3')

		const release = await holdRequests(page, 'PATCH')
		await item(page, 'Two').getByRole('checkbox', { name: 'Done' }).click()

		// Straight away: the server has not replied yet.
		await expect(items(page)).toHaveCount(1)
		await expect(item(page, 'Two')).toHaveCount(0)
		await expect(filter(page, 'Done')).toHaveAccessibleName('Done 1')
		await expect(filter(page, 'Open')).toHaveAccessibleName('Open 4')
		release()
		await page.reload()
		await expect(filter(page, 'Done')).toHaveAccessibleName('Done 1')
	})
})

test.describe('Requirement: Show an empty list clearly', () => {
	test('Scenario: Nothing done yet', async ({ page }) => {
		await add(page, 'Buy milk')

		await filter(page, 'Done').click()

		await expect(items(page)).toHaveCount(0)
		await expect(page.getByText('No done todos')).toBeVisible()
	})

	test('Scenario: Nothing done yet — the same for Open when every todo is done', async ({ page }) => {
		await add(page, 'Buy milk')
		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).check()

		await filter(page, 'Open').click()

		await expect(items(page)).toHaveCount(0)
		await expect(page.getByText('No open todos')).toBeVisible()
	})

	test('Scenario: No todos yet', async ({ page }) => {
		await expect(items(page)).toHaveCount(0)
		await expect(page.getByText('No todos yet')).toBeVisible()
	})

	test('Scenario: Loading or failed, not empty — while loading', async ({ page }) => {
		const release = await holdRequests(page, 'GET')
		await page.reload()

		await expect(page.getByRole('status')).toHaveText('Loading todos…')
		await expect(page.getByText('No todos yet')).toHaveCount(0)

		release()
		await expect(page.getByText('No todos yet')).toBeVisible()
		await expect(page.getByRole('status')).toHaveCount(0)
	})

	test('Scenario: Loading or failed, not empty — when loading fails', async ({ page }) => {
		await page.route('**/api/todos', (route) =>
			route.request().method() === 'GET'
				? route.fulfill({ status: 500, json: { error: 'Something went wrong' } })
				: route.continue()
		)
		await page.reload()

		await expect(page.getByRole('alert')).toHaveText("Couldn't load the todos. Reload the page to try again.")
		await expect(page.getByText('No todos yet')).toHaveCount(0)
		await expect(items(page)).toHaveCount(0)
	})
})

test.describe("Technical — Requirement: Errors don't reveal internals", () => {
	test("Scenario: A title the database can't store", async ({ page }) => {
		await newTitle(page).fill('Buy\u0000milk')
		await addButton(page).click()

		await expect(page.getByRole('alert')).toHaveText(
			"Title can't be saved: it contains a character that isn't allowed"
		)
		await expect(newTitle(page)).toHaveValue('Buy\u0000milk')
		await expect(items(page)).toHaveCount(0)
	})
})

test.describe('Requirement: Keep my todos', () => {
	test('Scenario: Come back later — reload', async ({ page }) => {
		await add(page, 'Buy milk', 'Buy bread', 'Buy eggs')
		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
		await page.getByRole('button', { name: 'Save' }).click()
		await item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' }).check()
		await item(page, 'Buy eggs').getByRole('button', { name: 'Delete' }).click()
		await expect(items(page)).toHaveCount(2)

		await page.reload()

		await expect(shownTitles(page)).toHaveText(['Buy bread', 'Buy oat milk'])
		await expect(item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' })).toBeChecked()
		await expect(item(page, 'Buy oat milk').getByRole('checkbox', { name: 'Done' })).not.toBeChecked()
	})

	test('Scenario: Come back later — restart', async ({ page }) => {
		const port = 8114
		const databaseUrl = createTestDatabase()
		let server = await startServer(databaseUrl, port)
		try {
			await page.goto(`http://localhost:${port}/`)
			await add(page, 'Buy milk', 'Buy bread', 'Buy eggs')
			await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
			await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
			await page.getByRole('button', { name: 'Save' }).click()
			await item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' }).check()
			await item(page, 'Buy eggs').getByRole('button', { name: 'Delete' }).click()
			await expect(items(page)).toHaveCount(2)

			await stopServer(server)
			server = await startServer(databaseUrl, port)
			await page.goto(`http://localhost:${port}/`)

			await expect(shownTitles(page)).toHaveText(['Buy bread', 'Buy oat milk'])
			await expect(item(page, 'Buy bread').getByRole('checkbox', { name: 'Done' })).toBeChecked()
			await expect(item(page, 'Buy oat milk').getByRole('checkbox', { name: 'Done' })).not.toBeChecked()
		} finally {
			await stopServer(server)
			dropTestDatabase(databaseUrl)
		}
	})
})
