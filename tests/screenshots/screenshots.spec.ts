import { expect, test } from '@playwright/test'
import { signUp } from '../e2e/ui'

// The prototype's data, in the app's layout (change 06).
test('Screenshots at phone and desktop widths', async ({ page }) => {
	await signUp(page, 'sam@example.com')
	const project = async (name: string) => (await (await page.request.post('/api/projects', { data: { name } })).json()).id
	const home = await project('Home')
	const errands = await project('Errands')
	const launch = await project('Website launch')
	await page.request.put(`/api/projects/${home}/star`)
	await page.request.put(`/api/projects/${errands}/star`)
	const todos: [string, number | null, string, boolean][] = [
		['Write launch post', launch, 'normal', false],
		['Reply to Sam', null, 'normal', true],
		['Read that article', null, 'low', false],
		['Book dentist', null, 'high', false],
		['Pay electricity bill', home, 'normal', true],
		['Sort old photos', home, 'low', false],
		['Buy milk', errands, 'normal', false],
		['Call the plumber', home, 'high', false],
		['Renew passport', errands, 'high', false]
	]
	for (const [title, projectId, priority, done] of todos) {
		const { id } = await (await page.request.post('/api/todos', { data: { title, projectId, priority } })).json()
		if (done) await page.request.patch(`/api/todos/${id}`, { data: { done: true } })
	}

	for (const theme of ['light', 'dark'] as const) {
		// As the account menu would: the theme cookie, then a fresh load (rendered by the server).
		await page.context().addCookies([{ name: 'theme', value: theme, url: process.env.E2E_BASE_URL! }])
		const suffix = theme === 'dark' ? '-dark' : ''
		for (const [name, width, height] of [
			['phone-390', 390, 844],
			['desktop-1440', 1440, 900]
		] as const) {
			await page.setViewportSize({ width, height })
			await page.goto('/')
			await expect(page.getByRole('list', { name: 'Todos' })).toBeVisible()
			await page.evaluate(() => Promise.all(document.getAnimations().map(({ finished }) => finished)))
			await page.screenshot({ path: `docs/screenshots/${name}${suffix}.png`, fullPage: true })
		}
	}

	// The phone's sidebar, opened from the menu button (light).
	await page.context().addCookies([{ name: 'theme', value: 'light', url: process.env.E2E_BASE_URL! }])
	await page.setViewportSize({ width: 390, height: 844 })
	await page.goto('/')
	await page.getByRole('button', { name: 'Open menu' }).click()
	await expect(page.getByRole('navigation', { name: 'Sidebar' })).toBeVisible()
	await page.waitForTimeout(500)
	await page.screenshot({ path: 'docs/screenshots/phone-390-menu.png' })
})
