import { expect, type Page, test } from '@playwright/test'
import { runSql } from './server'
import { add, deleteAllTodos, item, items, PASSWORD, signUp, uniqueEmail } from './ui'

const email = (page: Page) => page.getByRole('textbox', { name: 'Email' })
const password = (page: Page) => page.getByLabel('Password')
const heading = (page: Page) => page.getByRole('heading', { level: 1 })
const signedInAs = (page: Page) => page.getByText(/^Signed in as /)

const fillCredentials = async (page: Page, address: string, secret: string) => {
	await email(page).fill(address)
	await password(page).fill(secret)
}

test.describe('Requirement: Sign up', () => {
	test('Scenario: Create an account', async ({ page }) => {
		const address = uniqueEmail()
		await page.goto('/')

		await page.getByRole('button', { name: 'Create an account' }).click()
		await fillCredentials(page, address, PASSWORD)
		await page.getByRole('button', { name: 'Sign up' }).click()

		await expect(heading(page)).toHaveText('Todos')
		await expect(signedInAs(page)).toHaveText(`Signed in as ${address}`)
		await expect(page.getByRole('textbox', { name: 'New todo title' })).toBeVisible()
	})

	test('Scenario: Email already used', async ({ page, request }) => {
		const address = uniqueEmail()
		await request.post('/api/auth/sign-up', { data: { email: address, password: PASSWORD } })
		await page.goto('/')

		await page.getByRole('button', { name: 'Create an account' }).click()
		await fillCredentials(page, address, 'a different password')
		await page.getByRole('button', { name: 'Sign up' }).click()

		await expect(page.getByRole('alert')).toHaveText('That email is already taken')
		await expect(heading(page)).toHaveText('Create an account')
		await expect(signedInAs(page)).toHaveCount(0)
		// The first account still signs in with its own password: nothing was replaced.
		const signIn = await request.post('/api/auth/sign-in', { data: { email: address, password: PASSWORD } })
		expect(signIn.status()).toBe(200)
	})

	test('Scenario: Create an account — choosing Sign up twice quickly creates one account', async ({ page }) => {
		const address = uniqueEmail()
		await page.goto('/')
		await page.getByRole('button', { name: 'Create an account' }).click()
		await fillCredentials(page, address, PASSWORD)

		const signUps: number[] = []
		page.on('response', (response) => {
			if (response.url().endsWith('/api/auth/sign-up')) signUps.push(response.status())
		})
		await password(page).press('Enter')
		await password(page).press('Enter').catch(() => {})

		await expect(signedInAs(page)).toHaveText(`Signed in as ${address}`)
		expect(signUps).toEqual([201])
	})
})

test.describe('Requirement: Sign in and out', () => {
	test('Scenario: Sign in', async ({ page, request }) => {
		const address = uniqueEmail()
		await request.post('/api/auth/sign-up', { data: { email: address, password: PASSWORD } })
		await page.goto('/')

		await fillCredentials(page, address, PASSWORD)
		await page.getByRole('button', { name: 'Sign in' }).click()

		await expect(heading(page)).toHaveText('Todos')
		await expect(signedInAs(page)).toHaveText(`Signed in as ${address}`)
	})

	test('Scenario: Wrong password', async ({ page, request }) => {
		const address = uniqueEmail()
		await request.post('/api/auth/sign-up', { data: { email: address, password: PASSWORD } })
		await page.goto('/')

		await fillCredentials(page, address, 'not my password')
		await page.getByRole('button', { name: 'Sign in' }).click()

		await expect(page.getByRole('alert')).toHaveText('Email or password is wrong')
		await expect(heading(page)).toHaveText('Sign in')
		await page.reload()
		await expect(heading(page)).toHaveText('Sign in')
	})

	test('Requirement: Sign in and out — Sign out', async ({ page }) => {
		await signUp(page)
		await page.goto('/')

		await page.getByRole('button', { name: 'Sign out' }).click()

		await expect(heading(page)).toHaveText('Sign in')
		await page.reload()
		await expect(heading(page)).toHaveText('Sign in')
		expect((await page.request.get('/api/todos')).status()).toBe(401)
	})
})

test.describe('Requirement: Signed-in use only', () => {
	test('Scenario: Not signed in', async ({ page, browser }) => {
		const someoneElse = await browser.newPage()
		await signUp(someoneElse)
		await someoneElse.goto('/')
		await add(someoneElse, 'Buy milk')
		await someoneElse.close()

		const todoRequests: string[] = []
		page.on('request', (request) => request.url().includes('/api/todos') && todoRequests.push(request.url()))
		await page.goto('/')

		await expect(heading(page)).toHaveText('Sign in')
		await expect(email(page)).toBeVisible()
		await expect(items(page)).toHaveCount(0)
		await expect(page.getByText('Buy milk')).toHaveCount(0)
		expect(todoRequests).toEqual([])
	})
})

test.describe('Requirement: Show who did what', () => {
	test('Scenario: Someone else changes my todo', async ({ page, browser }) => {
		const me = await signUp(page, uniqueEmail('me'))
		await deleteAllTodos(page)
		await page.goto('/')
		await add(page, 'Buy milk')

		const them = await browser.newPage()
		const theirEmail = await signUp(them, uniqueEmail('them'))
		await them.goto('/')
		await item(them, 'Buy milk').getByRole('button', { name: 'Rename' }).click()
		await them.getByRole('textbox', { name: 'Todo title', exact: true }).fill('Buy oat milk')
		await them.getByRole('button', { name: 'Save' }).click()
		await expect(item(them, 'Buy oat milk')).toHaveCount(1)
		await them.close()

		await page.reload()
		const row = item(page, 'Buy oat milk')
		await expect(row.getByText(/^Created by /)).toHaveText(`Created by ${me}`)
		await expect(row.getByText(/^Last changed by /)).toHaveText(`Last changed by ${theirEmail}`)
	})

	test('Scenario: Todos from before accounts', async ({ page }) => {
		await signUp(page)
		await deleteAllTodos(page)
		// As change 01 stored them: no creator and no last changer.
		runSql(`insert into todos (title, done) values ('Old and done', true), ('Old and open', false)`)

		await page.goto('/')

		for (const [title, done] of [
			['Old and done', true],
			['Old and open', false]
		] as const) {
			const row = item(page, title)
			await expect(row.getByRole('checkbox', { name: 'Done' })).toBeChecked({ checked: done })
			await expect(row.getByText(/^Created by /)).toHaveCount(0)
			await expect(row.getByText(/^Last changed by /)).toHaveCount(0)
		}
	})
})

test.describe('Technical — Requirement: Passwords are never exposed', () => {
	test('Scenario: Look for my password', async ({ page }) => {
		const secret = 'my very own secret'
		const bodies: Promise<string>[] = []
		page.on('response', (response) => bodies.push(response.text().catch(() => '')))

		await page.goto('/')
		await page.getByRole('button', { name: 'Create an account' }).click()
		await fillCredentials(page, uniqueEmail(), secret)
		await page.getByRole('button', { name: 'Sign up' }).click()
		await add(page, 'Buy milk')
		await page.reload()
		await expect(item(page, 'Buy milk')).toHaveCount(1)
		await page.getByRole('button', { name: 'Sign out' }).click()
		await expect(heading(page)).toHaveText('Sign in')

		const texts = await Promise.all(bodies)
		expect(texts.length).toBeGreaterThan(5)
		for (const text of texts) expect(text).not.toContain(secret)
	})
})
