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
			await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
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

// Change 07: the table screens, light and dark, at 1440 pixels.
test('Screenshots of tables', async ({ page }) => {
	const XLSX = await import('xlsx')
	await signUp(page, 'owner@example.com')
	const suppliers = await (
		await page.request.post('/api/tables', {
			data: {
				name: 'Suppliers',
				module: 'Purchasing',
				columns: [
					{ name: 'Name', type: 'text', required: true },
					{ name: 'City', type: 'singleChoice', settings: { options: [{ value: 'Chennai', colour: 'sky' }, { value: 'Coimbatore', colour: 'green' }, { value: 'Madurai', colour: 'amber' }, { value: 'Salem', colour: 'rose' }] } },
					{ name: 'Active', type: 'yesNo' },
					{ name: 'Rating', type: 'wholeNumber' },
					{ name: 'Contact email', type: 'email' },
					{ name: 'Since', type: 'date' },
					{ name: 'Credit limit', type: 'currency' }
				]
			}
		})
	).json()
	const rows: [string, string, boolean, number | null, string, string, number][] = [
		['Acme Traders', 'Chennai', true, 4, 'ops@acme.in', '2019-03-12', 250000],
		['Sri Balaji Steels', 'Coimbatore', true, 5, 'sales@balaji.in', '2021-07-01', 500000],
		['Kovai Pumps', 'Coimbatore', false, null, 'kovai@pumps.in', '2016-11-15', 75000],
		['Madurai Mills', 'Madurai', true, 3, 'mm@mills.in', '2020-01-20', 120000],
		['Salem Castings', 'Salem', true, 4, 'info@salemc.in', '2018-05-02', 90000]
	]
	for (const [name, city, active, rating, email, since, limit] of rows) {
		const record = await (
			await page.request.post(suppliers.path, {
				data: {
					values: { name, city, active, rating, contact_email: email, since, credit_limit: limit },
					...(rating === null ? { flagged: { rating: 'n/a' } } : {})
				}
			})
		).json()
		if (name === 'Acme Traders') {
			await page.request.post(`/api/tables/${suppliers.id}/records/${record.id}/comments`, { data: { body: 'Called about delays on the March order.' } })
			await page.request.patch(`${suppliers.path}/${record.id}`, { data: { values: { rating: 5 }, version: record.version } })
		}
	}
	const settle = () => page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
	const workbook = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(
		workbook,
		XLSX.utils.aoa_to_sheet([
			['Supplier list 2026'],
			[],
			['Supplier name', 'City', 'Active', 'GSTIN', 'Rating', 'Contact email', 'Since'],
			...Array.from({ length: 120 }, (_, n) => [
				`Supplier ${n + 1}`,
				['Chennai', 'Coimbatore', 'Madurai', 'Salem'][n % 4],
				n % 5 ? 'Yes' : 'No',
				`33AAACA${String(n).padStart(4, '0')}F1Z5`,
				[17, 42, 99].includes(n) ? 'n/a' : (n % 5) + 1,
				n === 41 ? 'kovai@' : `supplier${n + 1}@example.in`,
				`${String((n % 28) + 1).padStart(2, '0')}/0${(n % 9) + 1}/20${10 + (n % 15)}`
			])
		]),
		'Suppliers'
	)
	const file = { name: 'suppliers-2026.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer }

	for (const theme of ['light', 'dark'] as const) {
		await page.context().addCookies([{ name: 'theme', value: theme, url: process.env.E2E_BASE_URL! }])
		const suffix = theme === 'dark' ? '-dark' : ''
		await page.setViewportSize({ width: 1440, height: 900 })

		await page.goto('/tables/new')
		await page.getByRole('textbox', { name: 'Table name' }).fill('Contacts')
		await page.getByRole('combobox', { name: 'Module' }).fill('Purchasing')
		await page.getByRole('button', { name: 'Add Email' }).click()
		await page.getByRole('button', { name: 'Add Single choice' }).click()
		await settle()
		await page.screenshot({ path: `docs/screenshots/tables-designer-1440${suffix}.png`, fullPage: true })

		await page.goto('/tables/new')
		await page.getByRole('tab', { name: 'Upload a file' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(file)
		await page.getByRole('combobox', { name: 'Module' }).fill('Purchasing')
		await expect(page.getByRole('region', { name: 'Dry run' })).toBeVisible()
		await settle()
		await page.screenshot({ path: `docs/screenshots/tables-import-review-1440${suffix}.png`, fullPage: true })

		await page.goto(`/tables/${suppliers.id}`)
		await expect(page.getByRole('grid')).toBeVisible()
		await page.getByRole('grid').getByRole('gridcell').nth(10).click()
		await settle()
		await page.screenshot({ path: `docs/screenshots/tables-grid-1440${suffix}.png` })

		await page.getByRole('grid').getByRole('row').nth(1).getByRole('rowheader').click()
		await expect(page.getByRole('list', { name: 'Comments and history' }).locator(':scope > li')).toHaveCount(3)
		await settle()
		await page.screenshot({ path: `docs/screenshots/tables-form-1440${suffix}.png` })
	}
})
