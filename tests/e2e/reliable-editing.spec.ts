import { expect, type Page, test } from '@playwright/test'
import { startDbProxy } from '../support/db-proxy'
import { createTestDatabase, dropTestDatabase, freePort, startServer, stopServer } from './server'
import { add, addButton, deleteAllTodos, item, items, newTitle, shownTitles, signUp, uniqueEmail } from './ui'

test.beforeEach(async ({ page }) => {
	await signUp(page, uniqueEmail('me'))
	await deleteAllTodos(page)
	await page.goto('/')
})

const editor = (page: Page) => page.getByRole('textbox', { name: 'Todo title', exact: true })
const todoNamed = async (page: Page, title: string): Promise<{ id: number; version: number }> => {
	const todos: { id: number; title: string; version: number }[] = await (await page.request.get('/api/todos')).json()
	return todos.find((todo) => todo.title === title)!
}

test.describe('Requirement: Competing edits are caught', () => {
	test('Scenario: Someone saved first', async ({ page, browser }) => {
		await add(page, 'Buy milk')
		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await editor(page).fill('Buy soy milk')

		// Meanwhile Sam renames it and saves first.
		const sam = await browser.newPage()
		const samsEmail = await signUp(sam, uniqueEmail('sam'))
		const milk = await todoNamed(sam, 'Buy milk')
		await sam.request.patch(`/api/todos/${milk.id}`, { data: { title: 'Buy oat milk', version: milk.version } })
		await sam.close()

		await page.getByRole('button', { name: 'Save' }).click()

		await expect(page.getByRole('alert')).toHaveText(`Not saved: ${samsEmail} changed it first, to: Buy oat milk`)
		await expect(editor(page)).toHaveValue('Buy soy milk')
		await page.getByRole('button', { name: 'Save mine anyway' }).click()

		await expect(editor(page)).toHaveCount(0)
		await expect(shownTitles(page)).toHaveText(['Buy soy milk'])
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy soy milk'])
	})

	test('Scenario: Someone deleted it', async ({ page, browser }) => {
		await add(page, 'Buy milk')
		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await editor(page).fill('Buy oat milk')

		const sam = await browser.newPage()
		await signUp(sam, uniqueEmail('sam'))
		await sam.request.delete(`/api/todos/${(await todoNamed(sam, 'Buy milk')).id}`)
		await sam.close()

		await page.getByRole('button', { name: 'Save' }).click()

		await expect(page.getByRole('alert')).toHaveText('This todo no longer exists: someone deleted it. Your text is kept here.')
		await expect(editor(page)).toHaveValue('Buy oat milk')
		await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
		await page.reload()
		await expect(items(page)).toHaveCount(0)
	})
})

test.describe('Requirement: Failed saves can be retried', () => {
	test("Scenario: The server can't be reached", async ({ page }) => {
		await add(page, 'Buy milk')
		await page.route('**/api/todos/*', (route) =>
			route.request().method() === 'PATCH' ? route.abort('internetdisconnected') : route.continue()
		)

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await editor(page).fill('Buy oat milk')
		await page.getByRole('button', { name: 'Save' }).click()

		await expect(page.getByRole('alert')).toHaveText("Not saved: couldn't reach the server. Your text is still here.")
		await expect(editor(page)).toHaveValue('Buy oat milk')

		// The server is back.
		await page.unroute('**/api/todos/*')
		await page.getByRole('button', { name: 'Retry' }).click()

		await expect(editor(page)).toHaveCount(0)
		await expect(shownTitles(page)).toHaveText(['Buy oat milk'])
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy oat milk'])
	})
})

test.describe('Requirement: No duplicates from lost replies', () => {
	test('Scenario: The reply is lost', async ({ page }) => {
		let lost = false
		await page.route('**/api/todos', async (route) => {
			if (route.request().method() !== 'POST' || lost) return route.continue()
			// The add reaches the server and is saved, but its reply never arrives.
			lost = true
			await route.fetch()
			await route.abort('connectionreset')
		})

		await newTitle(page).fill('Buy milk')
		await addButton(page).click()
		await expect(page.getByRole('alert')).toHaveText("Not added: Couldn't reach the server. Your text is still here. Retry")
		await page.getByRole('button', { name: 'Retry' }).click()

		await expect(shownTitles(page)).toHaveText(['Buy milk'])
		await expect(newTitle(page)).toHaveValue('')
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
	})
})

test.describe('Requirement: An unavailable database is never hidden', () => {
	test('Scenario: The database goes away and returns', async ({ page }) => {
		const databaseUrl = createTestDatabase()
		const proxy = await startDbProxy(databaseUrl)
		const port = await freePort()
		const base = `http://localhost:${port}`
		const server = await startServer(proxy.url, port)
		try {
			await signUp(page, uniqueEmail(), base)
			await page.goto(`${base}/`)
			await add(page, 'Before the outage')

			await proxy.stop()
			await newTitle(page).fill('During the outage')
			await addButton(page).click()
			await expect(page.getByRole('alert')).toHaveText(
				"Not added: Can't save right now: the database is unavailable. Try again shortly. Your text is still here. Retry"
			)
			await expect(newTitle(page)).toHaveValue('During the outage')
			expect((await page.request.get(`${base}/api/health/ready`)).status()).toBe(503)

			await proxy.start()
			await page.getByRole('button', { name: 'Retry' }).click()

			await expect(shownTitles(page)).toHaveText(['During the outage', 'Before the outage'])
			await page.reload()
			await expect(shownTitles(page)).toHaveText(['During the outage', 'Before the outage'])
			expect((await page.request.get(`${base}/api/health/ready`)).status()).toBe(200)
		} finally {
			await stopServer(server)
			await proxy.stop().catch(() => {})
			dropTestDatabase(databaseUrl)
		}
	})

	test('Requirement: An unavailable database is never hidden — a page opened during the outage says so', async ({ page }) => {
		const databaseUrl = createTestDatabase()
		const proxy = await startDbProxy(databaseUrl)
		const port = await freePort()
		const base = `http://localhost:${port}`
		const server = await startServer(proxy.url, port)
		try {
			await signUp(page, uniqueEmail(), base)
			await page.goto(`${base}/`)
			await add(page, 'Before the outage')

			await proxy.stop()
			await page.reload()

			await expect(page.getByRole('alert')).toHaveText(
				'The database is unavailable, so the app can’t load your todos right now. Nothing is lost. Try again shortly. Try again'
			)
			// Not mistaken for being signed out.
			await expect(page.getByRole('textbox', { name: 'Email' })).toHaveCount(0)
			await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0)

			await proxy.start()
			await page.getByRole('button', { name: 'Try again' }).click()

			await expect(page.getByRole('alert')).toHaveCount(0)
			await expect(shownTitles(page)).toHaveText(['Before the outage'])
		} finally {
			await stopServer(server)
			await proxy.stop().catch(() => {})
			dropTestDatabase(databaseUrl)
		}
	})
})
