import { expect, test } from '@playwright/test'
import { runSql } from '../e2e/server'
import { signUp } from '../e2e/ui'

test('Screenshots at phone and desktop widths', async ({ page }) => {
	await signUp(page, 'sam@example.com')
	const project = async (name: string) => (await (await page.request.post('/api/projects', { data: { name } })).json()).id
	const home = await project('Home')
	const errands = await project('Errands')
	const todo = async (data: Record<string, unknown>) => (await (await page.request.post('/api/todos', { data })).json()).id
	runSql(`insert into todos (title) values ('${'Notes from the planning meeting about the budget, hiring and the billing move, '.repeat(3).trim()}')`)
	await todo({ title: 'Call the plumber about the leak under the kitchen sink', projectId: home, priority: 'high' })
	const done = await todo({ title: 'Buy milk', projectId: errands })
	await page.request.patch(`/api/todos/${done}`, { data: { done: true } })
	await todo({ title: 'Post the birthday card', projectId: errands, priority: 'low' })
	await todo({ title: 'Book the dentist 🦷' })

	for (const [name, width] of [
		['phone-390', 390],
		['desktop-1440', 1440]
	] as const) {
		await page.setViewportSize({ width, height: 900 })
		await page.goto('/')
		await expect(page.getByRole('list', { name: 'Todos' })).toBeVisible()
		await page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true })
	}
})
