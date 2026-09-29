import { expect, test } from '@playwright/test'
import { add, deleteAllTodos, item, newTitle, shownTitles, signUp } from './ui'

test.beforeEach(async ({ page }) => {
	await signUp(page)
	await deleteAllTodos(page)
	await page.goto('/')
})

test.describe('Requirement: Set a priority', () => {
	test('Scenario: Make it urgent', async ({ page }) => {
		await add(page, 'Buy bread', 'Buy milk', 'Buy eggs')
		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).check()

		await item(page, 'Buy milk').getByRole('combobox', { name: 'Priority' }).selectOption({ label: 'High' })

		const check = async () => {
			const milk = item(page, 'Buy milk')
			await expect(milk.getByRole('combobox', { name: 'Priority' })).toHaveValue('high')
			await expect(milk.getByRole('checkbox', { name: 'Done' })).toBeChecked()
			await expect(shownTitles(page)).toHaveText(['Buy eggs', 'Buy milk', 'Buy bread'])
		}
		await check()
		await page.reload()
		await check()
	})

	test('Scenario: Add without choosing', async ({ page }) => {
		await expect(page.getByRole('combobox', { name: 'New todo priority' })).toHaveValue('normal')
		await newTitle(page).fill('Call Sam')
		await newTitle(page).press('Enter')

		await expect(item(page, 'Call Sam').getByRole('combobox', { name: 'Priority' })).toHaveValue('normal')
		await page.reload()
		await expect(item(page, 'Call Sam').getByRole('combobox', { name: 'Priority' })).toHaveValue('normal')
	})

	test('Requirement: Set a priority — choosing one when adding', async ({ page }) => {
		await page.getByRole('combobox', { name: 'New todo priority' }).selectOption({ label: 'Low' })
		await add(page, 'Water the plants')

		await expect(item(page, 'Water the plants').getByRole('combobox', { name: 'Priority' })).toHaveValue('low')
		// The next add starts from Normal again.
		await expect(page.getByRole('combobox', { name: 'New todo priority' })).toHaveValue('normal')
	})
})
