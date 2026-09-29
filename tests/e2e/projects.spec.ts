import { expect, type Page, test } from '@playwright/test'
import { runSql } from './server'
import { add, addButton, deleteAllTodos, filter, item, items, newTitle, shownTitles, signUp } from './ui'

const projectView = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Show projects' }).getByRole('button', { name, exact: true })

// Projects and todos made through the API, as someone else might have.
const createProject = async (page: Page, name: string): Promise<number> =>
	(await (await page.request.post('/api/projects', { data: { name } })).json()).id
const createTodo = async (page: Page, data: Record<string, unknown>) => {
	const todo = await (await page.request.post('/api/todos', { data })).json()
	if (data.done) await page.request.patch(`/api/todos/${todo.id}`, { data: { done: true } })
	return todo
}

const deleteAllProjects = async (page: Page) => {
	const projects: { id: number }[] = await (await page.request.get('/api/projects')).json()
	for (const { id } of projects) await page.request.delete(`/api/projects/${id}`)
}

test.beforeEach(async ({ page }) => {
	await signUp(page)
	await deleteAllTodos(page)
	await deleteAllProjects(page)
	await page.goto('/')
})

// 190 letters, 5 thumbs with skin tone and 5 families (each several code points): 200 characters.
const family = '\u{1F468}‍\u{1F469}‍\u{1F467}'
const emojiTitle = `${'a'.repeat(190)}${'\u{1F44D}\u{1F3FD}'.repeat(5)}${family.repeat(5)}`

test.describe('Requirement: Manage projects', () => {
	test('Scenario: Create a project', async ({ page }) => {
		await page.getByRole('textbox', { name: 'New project name' }).fill('Home')
		await page.getByRole('button', { name: 'Create project' }).click()

		await expect(projectView(page, 'Home')).toBeVisible()
		await expect(page.getByRole('textbox', { name: 'New project name' })).toHaveValue('')
		await page.reload()
		await expect(projectView(page, 'Home')).toBeVisible()
	})

	test('Requirement: Manage projects — rename and delete', async ({ page }) => {
		await createProject(page, 'Home')
		await page.reload()

		await projectView(page, 'Home').click()
		await page.getByRole('button', { name: 'Rename project' }).click()
		await page.getByRole('textbox', { name: 'Project name', exact: true }).fill('House')
		await page.getByRole('button', { name: 'Save name' }).click()
		await expect(projectView(page, 'House')).toBeVisible()

		await page.getByRole('button', { name: 'Delete project' }).click()
		await expect(projectView(page, 'House')).toHaveCount(0)
		await expect(projectView(page, 'All projects')).toHaveAttribute('aria-pressed', 'true')
	})
})

test.describe('Requirement: Put todos in projects', () => {
	test('Scenario: Move a todo', async ({ page }) => {
		const home = await createProject(page, 'Home')
		await createProject(page, 'Errands')
		await createTodo(page, { title: 'Buy milk', projectId: home, priority: 'high', done: true })
		await page.reload()

		await item(page, 'Buy milk').getByRole('combobox', { name: 'Project' }).selectOption({ label: 'Errands' })
		await projectView(page, 'Errands').click()

		const milk = item(page, 'Buy milk')
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
		await expect(milk.getByRole('combobox', { name: 'Priority' })).toHaveValue('high')
		await expect(milk.getByRole('checkbox', { name: 'Done' })).toBeChecked()
		await projectView(page, 'Home').click()
		await expect(items(page)).toHaveCount(0)
		await page.reload()
		await projectView(page, 'Errands').click()
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
	})

	test('Requirement: Put todos in projects — take it out, and adding while a project is chosen', async ({ page }) => {
		await createProject(page, 'Home')
		await page.reload()
		await projectView(page, 'Home').click()
		await add(page, 'Water the plants')

		await item(page, 'Water the plants').getByRole('combobox', { name: 'Project' }).selectOption({ label: 'No project' })
		await expect(items(page)).toHaveCount(0)
		await projectView(page, 'No project').click()
		await expect(shownTitles(page)).toHaveText(['Water the plants'])
	})
})

test.describe('Requirement: View by project', () => {
	test("Scenario: One project's open work", async ({ page }) => {
		const errands = await createProject(page, 'Errands')
		const home = await createProject(page, 'Home')
		await createTodo(page, { title: 'Post letter', projectId: errands, done: true })
		await createTodo(page, { title: 'Buy milk', projectId: errands })
		await createTodo(page, { title: 'Buy stamps', projectId: errands })
		await createTodo(page, { title: 'Fix the tap', projectId: home })
		await createTodo(page, { title: 'Call Sam' })
		await page.reload()

		await projectView(page, 'Errands').click()
		await filter(page, 'Open').click()

		await expect(shownTitles(page)).toHaveText(['Buy stamps', 'Buy milk'])
		await expect(filter(page, 'All')).toHaveAccessibleName('All 3')
		await expect(filter(page, 'Open')).toHaveAccessibleName('Open 2')
		await expect(filter(page, 'Done')).toHaveAccessibleName('Done 1')

		await projectView(page, 'No project').click()
		await expect(shownTitles(page)).toHaveText(['Call Sam'])
		await expect(filter(page, 'All')).toHaveAccessibleName('All 1')
	})
})

test.describe('Requirement: Keep projects that still have todos', () => {
	test('Scenario: Delete a busy project', async ({ page }) => {
		const errands = await createProject(page, 'Errands')
		await createTodo(page, { title: 'Buy milk', projectId: errands })
		await page.reload()

		await projectView(page, 'Errands').click()
		await page.getByRole('button', { name: 'Delete project' }).click()

		await expect(page.getByRole('alert')).toHaveText('This project still has todos: move or delete them first')
		await page.reload()
		await projectView(page, 'Errands').click()
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
	})
})

test.describe('Requirement: Titles follow clear rules', () => {
	test("Scenario: A title that's too long", async ({ page }) => {
		const tooLong = 'a'.repeat(201)
		await newTitle(page).fill(tooLong)
		await addButton(page).click()

		await expect(page.getByRole('alert')).toHaveText(
			'Not added: Title is too long: 201 characters, at most 200. Your text is still here.'
		)
		await expect(newTitle(page)).toHaveValue(tooLong)
		await expect(items(page)).toHaveCount(0)
	})

	test("Scenario: A title that's too long — renaming", async ({ page }) => {
		await add(page, 'Buy milk')
		const tooLong = 'b'.repeat(201)

		await item(page, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		const editor = page.getByRole('textbox', { name: 'Todo title', exact: true })
		await editor.fill(tooLong)
		await editor.press('Enter')

		await expect(page.getByRole('alert')).toHaveText(
			'Not saved: Title is too long: 201 characters, at most 200. Your text is still here to fix.'
		)
		await expect(editor).toHaveValue(tooLong)
		await page.reload()
		await expect(shownTitles(page)).toHaveText(['Buy milk'])
	})

	test('Scenario: Emoji count as characters', async ({ page }) => {
		await newTitle(page).fill(emojiTitle)
		await addButton(page).click()

		await expect(shownTitles(page)).toHaveText([emojiTitle])
		await page.reload()
		await expect(shownTitles(page)).toHaveText([emojiTitle])
	})

	test('Requirement: Titles follow clear rules — existing titles that break them are listed, not changed', async ({
		page
	}) => {
		const long = 'x'.repeat(224)
		runSql(`insert into todos (title) values ('${long}')`)
		await page.reload()

		const toFix = page.getByRole('list', { name: 'Titles to fix' }).getByRole('listitem')
		await expect(toFix).toHaveText([`${long} Title is too long: 224 characters, at most 200`])
		await expect(shownTitles(page)).toHaveText([long])

		await item(page, long).getByRole('button', { name: 'Rename' }).click()
		await page.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Short and fine')
		await page.getByRole('button', { name: 'Save' }).click()

		await expect(shownTitles(page)).toHaveText(['Short and fine'])
		await expect(page.getByRole('heading', { name: 'Titles to fix' })).toHaveCount(0)
	})
})
