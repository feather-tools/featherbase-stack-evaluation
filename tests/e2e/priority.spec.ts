import { expect, test } from '@playwright/test'
import { add, deleteAllTodos, item, newTitle, priorityBadge, shownTitles, signUp } from './ui'

test.beforeEach(async ({ page }) => {
	await signUp(page)
	await deleteAllTodos(page)
	await page.goto('/')
})

test.describe('Requirement: Set a priority', () => {
	test('Scenario: Make it urgent', async ({ page }) => {
		await add(page, 'Buy bread', 'Buy milk', 'Buy eggs')
		await item(page, 'Buy milk').getByRole('checkbox', { name: 'Done' }).check()

		// Change 06: the badge cycles Low → Normal → High.
		await priorityBadge(page, 'Buy milk').click()

		const check = async () => {
			const milk = item(page, 'Buy milk')
			await expect(priorityBadge(page, 'Buy milk')).toHaveAccessibleName('Priority: High')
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

		await expect(priorityBadge(page, 'Call Sam')).toHaveAccessibleName('Priority: Normal')
		await page.reload()
		await expect(priorityBadge(page, 'Call Sam')).toHaveAccessibleName('Priority: Normal')
	})

	test('Requirement: Set a priority — choosing one when adding', async ({ page }) => {
		await page.getByRole('combobox', { name: 'New todo priority' }).selectOption({ label: 'Low' })
		await add(page, 'Water the plants')

		await expect(priorityBadge(page, 'Water the plants')).toHaveAccessibleName('Priority: Low')
		// The next add starts from Normal again.
		await expect(page.getByRole('combobox', { name: 'New todo priority' })).toHaveValue('normal')
	})
})
