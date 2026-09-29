import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { PASSWORD, sidebar, signUp, uniqueEmail } from './ui'

// Change 07: tables, in the browser, found by accessible names.

type Json = Record<string, any>
let counter = 0
const unique = () => `${Date.now() % 100000}-${++counter}`

const createTable = async (page: Page, name: string, module: string, columns: Json[]) => {
	const response = await page.request.post('/api/tables', { data: { name, module, columns } })
	expect(response.status()).toBe(201)
	return (await response.json()) as Json
}
const addRecord = async (page: Page, table: Json, values: Json) => {
	const response = await page.request.post(table.path, { data: { values } })
	expect(response.status()).toBe(201)
	return (await response.json()) as Json
}
const recordsOf = async (page: Page, table: Json, query = '') => ((await (await page.request.get(`${table.path}${query}`)).json()) as Json).records as Json[]

const grid = (page: Page) => page.getByRole('grid')
// A data row (1 is the first) and a cell in it by column position (1 is the first column).
const row = (page: Page, index: number) => grid(page).getByRole('row').nth(index)
const cell = (page: Page, rowIndex: number, column: number) => row(page, rowIndex).getByRole('gridcell').nth(column - 1)
const columnNames = (page: Page) => grid(page).getByRole('columnheader')
// Every data row's cells as shown, row by row.
const shown = async (page: Page) => {
	const rows = await grid(page).getByRole('row').all()
	const values: string[][] = []
	for (const each of rows.slice(1)) values.push((await each.getByRole('gridcell').allTextContents()).map((text) => text.trim()))
	return values
}
const openTable = async (page: Page, table: Json) => {
	await page.goto(`/tables/${table.id}`)
	await expect(grid(page)).toBeVisible()
	// Its records have arrived.
	await expect(grid(page)).toHaveAttribute('aria-busy', 'false')
}
// A workbook made in the test, as a file to upload.
const xlsxFile = (name: string, rows: unknown[][], sheetName = 'Suppliers', extraSheets: { name: string; hidden?: boolean; rows: unknown[][] }[] = []) => {
	const book = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheetName)
	for (const extra of extraSheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(extra.rows), extra.name)
	if (extraSheets.some(({ hidden }) => hidden)) book.Workbook = { Sheets: [{ Hidden: 0 as const }, ...extraSheets.map(({ hidden }) => ({ Hidden: hidden ? (1 as const) : (0 as const) }))] }
	return { name, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer }
}
const readDownload = async (path: string) => XLSX.read(readFileSync(path))

const suppliers = [
	{ name: 'Name', type: 'text', required: true },
	{ name: 'Rating', type: 'wholeNumber' },
	{ name: 'Active', type: 'yesNo' }
]

test.beforeEach(async ({ page }) => {
	await signUp(page)
})

test.describe('Requirement: One designer, three ways in', () => {
	test('Scenario: Design a table on screen', async ({ page }) => {
		await page.goto('/')
		await sidebar(page).getByRole('link', { name: 'New table' }).click()
		await page.getByRole('textbox', { name: 'Table name' }).fill('Suppliers')
		await page.getByRole('combobox', { name: 'Module' }).fill('Purchasing')
		const column = (n: number) => page.getByRole('listitem', { name: new RegExp(`^Column ${n}:`) })
		await column(1).getByRole('checkbox', { name: 'Required' }).check()
		await page.getByRole('button', { name: 'Add Number' }).click()
		await column(2).getByRole('textbox', { name: 'Column name' }).fill('Rating')
		await column(2).getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Whole number' })
		await page.getByRole('button', { name: 'Add Yes/No' }).click()
		await column(3).getByRole('textbox', { name: 'Column name' }).fill('Active')
		await page.getByRole('button', { name: 'Create table' }).click()

		await expect(page.getByRole('heading', { level: 2 })).toHaveText('Suppliers')
		const purchasing = sidebar(page).getByRole('list', { name: 'Purchasing' })
		await expect(purchasing.getByRole('link')).toHaveText(['Suppliers'])
		await expect(columnNames(page)).toHaveText(['Row#', 'Name *', 'Rating', 'Active'])
		// Ready for rows.
		await expect(page.getByText('0 rows', { exact: true })).toBeVisible()
	})

	test('Requirement: One designer, three ways in — choice colours and a column description (the Data block)', async ({ page }) => {
		const module = `Sales ${unique()}`
		await page.goto('/tables/new')
		await page.getByRole('textbox', { name: 'Table name' }).fill('Leads')
		await page.getByRole('combobox', { name: 'Module' }).fill(module)
		const column = (n: number) => page.getByRole('listitem', { name: new RegExp(`^Column ${n}:`) })
		await page.getByRole('button', { name: 'Add Single choice' }).click()
		await column(2).getByRole('textbox', { name: 'Column name' }).fill('Region')
		await column(2).getByRole('textbox', { name: 'Options (comma-separated)' }).fill('North, South')
		await column(2).getByRole('textbox', { name: 'Options (comma-separated)' }).blur()
		await column(2).getByRole('combobox', { name: 'Colour of North' }).selectOption({ label: 'Green' })
		await column(2).getByRole('textbox', { name: 'Description' }).fill('Where the lead is based')
		await page.getByRole('button', { name: 'Create table' }).click()
		await expect(page.getByRole('heading', { level: 2 })).toHaveText('Leads')

		const table = ((await (await page.request.get('/api/tables')).json()) as Json[]).find(({ name, module: { name: m } }) => name === 'Leads' && m === module)!
		const region = table.columns.find(({ name }: Json) => name === 'Region')
		expect([region.description, region.settings.options]).toEqual(['Where the lead is based', [{ value: 'North', colour: 'green' }, { value: 'South' }]])

		// The colour is what the grid shows, and the description is the form's hint.
		await addRecord(page, table, { name: 'Acme', region: 'North' })
		await openTable(page, table)
		await expect(cell(page, 1, 2).locator('span').first()).toHaveClass(/bg-green-100/)
		await row(page, 1).getByRole('rowheader').click()
		await expect(page.getByRole('dialog', { name: 'Acme' }).getByRole('radiogroup', { name: 'Region' })).toHaveAccessibleDescription('Where the lead is based')
		await page.keyboard.press('Escape')

		// And both can be changed later.
		await page.goto(`/tables/${table.id}/columns`)
		const edit = page.getByRole('listitem', { name: 'Column Region' })
		await edit.getByRole('combobox', { name: 'Colour of South' }).selectOption({ label: 'Rose' })
		await edit.getByRole('textbox', { name: 'Description' }).fill('Sales region')
		await edit.getByRole('button', { name: 'Save Region' }).click()
		await expect(page.getByRole('status')).toHaveText('Saved Region')
		const changed = ((await (await page.request.get(`/api/tables/${table.id}`)).json()) as Json).columns.find(({ name }: Json) => name === 'Region')
		expect([changed.description, changed.settings.options]).toEqual(['Sales region', [{ value: 'North', colour: 'green' }, { value: 'South', colour: 'rose' }]])
	})

	test('Requirement: One designer, three ways in — from a pasted header row', async ({ page }) => {
		await page.goto('/tables/new')
		await page.getByRole('tab', { name: 'Paste a header row' }).click()
		await page.getByRole('textbox', { name: /Header row/ }).fill('Code\tPrice\tSince\nP1\t₹120.50\t12/03/2019\nP2\t₹99\t01/07/2021')
		await page.getByRole('button', { name: 'Use these columns' }).click()

		const columns = page.getByRole('list', { name: 'Columns' }).getByRole('listitem')
		await expect(columns).toHaveCount(3)
		for (const [n, name, type] of [
			[0, 'Code', 'Text'],
			[1, 'Price', 'Currency'],
			[2, 'Since', 'Date']
		] as const) {
			await expect(columns.nth(n).getByRole('textbox', { name: 'Column name' })).toHaveValue(name)
			await expect(columns.nth(n).getByRole('combobox', { name: 'Type' }).locator('option:checked')).toHaveText(type)
		}
	})
})

test.describe('Requirement: Import from Excel', () => {
	test('Scenario: Import a supplier list', async ({ page }) => {
		// Two title rows, then the header, then 120 suppliers; the fifth column has three non-numbers.
		const rows: unknown[][] = [
			['Supplier list 2026'],
			[],
			['Supplier name', 'City', 'Active', 'GSTIN', 'Turnover'],
			...Array.from({ length: 120 }, (_, n) => [
				`Supplier ${n + 1}`,
				['Chennai', 'Coimbatore', 'Madurai'][n % 3],
				n % 4 ? 'Yes' : 'No',
				`33AAACA${String(n).padStart(4, '0')}F1Z5`,
				[17, 42, 99].includes(n) ? 'n/a' : 1000 + n + 0.5
			])
		]
		const module = `Purchasing ${unique()}`
		await page.goto('/tables/new')
		await page.getByRole('tab', { name: 'Upload a file' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(
			xlsxFile('suppliers-2026.xlsx', rows, 'Suppliers', [{ name: 'Notes', hidden: true, rows: [['A note']] }])
		)
		// Two sheets: nothing is chosen for me, and the hidden one says so.
		const sheet = page.getByRole('combobox', { name: 'Sheet' })
		await expect(sheet.locator('option')).toHaveText(['Choose a sheet', 'Suppliers', 'Notes (hidden)'])
		await sheet.selectOption({ label: 'Suppliers' })
		await expect(page.getByRole('combobox', { name: 'Header row' }).locator('option:checked')).toHaveText(
			'Row 3: Supplier name, City, Active'
		)
		await page.getByRole('combobox', { name: 'Module' }).fill(module)

		const columns = page.getByRole('list', { name: 'Columns' }).getByRole('listitem')
		const typeOf = (n: number) => columns.nth(n).getByRole('combobox', { name: 'Type' }).locator('option:checked')
		await expect(typeOf(2)).toHaveText('Yes/No')
		await expect(typeOf(4)).toHaveText('Number')
		await expect(columns.nth(4).getByText(/values don't fit|All \d+ fit/)).toHaveText("3 of 120 values don't fit")
		await expect(typeOf(3)).toHaveText('Text')
		await expect(page.getByRole('region', { name: 'Dry run' })).toContainText('117 will import3 will fail')
		await expect(page.getByRole('list', { name: 'Rows that fail' }).getByRole('listitem')).toHaveText([
			'Row 21: Turnover: "n/a" is not a number',
			'Row 46: Turnover: "n/a" is not a number',
			'Row 103: Turnover: "n/a" is not a number'
		])

		await page.getByRole('button', { name: 'Create table and import 117 rows' }).click()

		await expect(page.getByRole('heading', { level: 2 })).toHaveText('suppliers 2026 is ready')
		await expect(page.getByText('117 imported', { exact: true })).toBeVisible()
		const downloading = page.waitForEvent('download')
		await page.getByRole('button', { name: 'Download 3 failed rows' }).click()
		const failed = await readDownload(await (await downloading).path())
		expect(XLSX.utils.sheet_to_json(failed.Sheets['Failed rows'], { header: 1 })).toEqual([
			['Row', 'Supplier name', 'City', 'Active', 'GSTIN', 'Turnover', 'Reason'],
			[21, 'Supplier 18', 'Madurai', 'Yes', '33AAACA0017F1Z5', 'n/a', 'Turnover: "n/a" is not a number'],
			[46, 'Supplier 43', 'Chennai', 'Yes', '33AAACA0042F1Z5', 'n/a', 'Turnover: "n/a" is not a number'],
			[103, 'Supplier 100', 'Chennai', 'Yes', '33AAACA0099F1Z5', 'n/a', 'Turnover: "n/a" is not a number']
		])
		await page.getByRole('button', { name: 'Open table' }).click()
		await expect(page.getByText('117 rows', { exact: true })).toBeVisible()
		await expect(cell(page, 1, 1)).toHaveText('Supplier 1')
	})
})

test.describe("Date & time in the viewer's time zone", () => {
	test("Rules at a glance — dates and times from Excel land as the sheet shows them, and show in the viewer's time zone", async ({ browser }) => {
		const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL, timezoneId: 'Asia/Kolkata' })
		const page = await context.newPage()
		await signUp(page)
		const serial = (Date.UTC(2026, 2, 15) - Date.UTC(1899, 11, 30)) / 86400000
		await page.goto('/tables/new')
		await page.getByRole('tab', { name: 'Upload a file' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(
			xlsxFile('visits.xlsx', [
				['Name', 'Joined', 'Visit'],
				['Acme', { t: 'n', v: serial, z: 'dd/mm/yyyy' }, { t: 'n', v: serial + 16 / 24, z: 'dd/mm/yyyy hh:mm' }],
				['Kovai', { t: 'n', v: serial + 1, z: 'dd/mm/yyyy' }, { t: 'n', v: serial + 1 + 9.5 / 24, z: 'dd/mm/yyyy hh:mm' }]
			])
		)
		const columns = page.getByRole('list', { name: 'Columns' }).getByRole('listitem')
		await expect(columns.nth(1).getByRole('combobox', { name: 'Type' }).locator('option:checked')).toHaveText('Date')
		await expect(columns.nth(2).getByRole('combobox', { name: 'Type' }).locator('option:checked')).toHaveText('Date & time')
		await page.getByRole('textbox', { name: 'Table name' }).fill('Visits')
		await page.getByRole('combobox', { name: 'Module' }).fill(`Sales ${unique()}`)
		await page.getByRole('button', { name: /^Create table and import 2 rows$/ }).click()
		await expect(page.getByRole('heading', { level: 2 })).toHaveText('Visits is ready')
		await page.getByRole('button', { name: 'Open table' }).click()
		await expect(grid(page)).toHaveAttribute('aria-busy', 'false')

		const table = ((await (await page.request.get('/api/tables')).json()) as Json[]).find(({ name }) => name === 'Visits')!
		expect((await recordsOf(page, table)).map(({ values }) => [values.joined, values.visit])).toEqual([
			['2026-03-15', '2026-03-15T10:30:00.000Z'],
			['2026-03-16', '2026-03-16T04:00:00.000Z']
		])
		expect(await shown(page)).toEqual([
			['Acme', '15/03/2026', '15/03/2026 16:00'],
			['Kovai', '16/03/2026', '16/03/2026 09:30']
		])
		// Editing starts from the clock I see, and what I type is my time.
		await cell(page, 1, 3).click()
		await page.keyboard.press('Enter')
		await expect(page.getByLabel('Visit, row 1')).toHaveValue('2026-03-15T16:00')
		await page.keyboard.press('Escape')
		await page.keyboard.type('15/03/2026 18:00')
		await page.keyboard.press('Enter')
		await expect.poll(async () => (await recordsOf(page, table))[0].values.visit).toBe('2026-03-15T12:30:00.000Z')
		// "is" a day means that day on my calendar: 16/03 09:30 here is 04:00 UTC the same day, and 15/03 18:00 is not 16/03.
		const onDay = async (day: string) =>
			(await recordsOf(page, table, `?timeZone=Asia%2FKolkata&filter=${encodeURIComponent(JSON.stringify([{ column: 'visit', op: 'is', value: day }]))}`)).map(({ values }) => values.name)
		expect(await onDay('16/03/2026')).toEqual(['Kovai'])
		expect(await onDay('15/03/2026')).toEqual(['Acme'])
		await context.close()
	})
})

test.describe('Technical — bad input is a 4xx (the running server)', () => {
	test("Technical — a NUL in a table's address is a 422, never a 500", async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [{ name: 'Name', type: 'text' }])
		const [, , module, name] = (table.path as string).split('/').filter(Boolean)
		for (const path of [`/api/data/${module.slice(0, 3)}%00${module.slice(3)}/${name}`, `/api/data/${module}/${name.slice(0, 3)}%00${name.slice(3)}`, `/api/data/%00/${name}`]) {
			const response = await page.request.get(path)
			expect([path, response.status(), (await response.json()).error]).toEqual([path, 422, "Text can't contain the NUL character (\\0)"])
		}
	})
})

test.describe('Requirement: Import from Excel — the row limit (F11)', () => {
	test('Requirement: Import from Excel — a file over 50,000 rows is told so before anything is made', async ({ page }) => {
		await page.goto('/tables/new')
		await page.getByRole('tab', { name: 'Upload a file' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(xlsxFile('big.xlsx', [['Code'], ...Array.from({ length: 50001 }, (_, n) => [`C${n}`])]))
		await page.getByRole('textbox', { name: 'Table name' }).fill('Big')
		await page.getByRole('combobox', { name: 'Module' }).fill(`Sales ${unique()}`)
		await expect(page.getByRole('region', { name: 'Dry run' })).toContainText(
			'This file has 50,001 rows; at most 50,000 can be imported at once. Split it, then import the rest into the table.'
		)
		await expect(page.getByRole('button', { name: /^Create table/ })).toBeDisabled()
		expect(((await (await page.request.get('/api/tables')).json()) as Json[]).filter(({ name }) => name === 'Big')).toEqual([])
	})
})

test.describe('Requirement: Export — what I export imports back unchanged (F10, D78)', () => {
	for (const format of ['csv', 'xlsx'] as const)
		test(`Requirement: Export — a ${format} export re-imported into the same table changes nothing, for every type`, async ({ browser }) => {
			const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL, timezoneId: 'Asia/Kolkata' })
			const page = await context.newPage()
			await signUp(page)
			const module = `Round ${unique()}`
			const cities = await createTable(page, 'Cities', module, [{ name: 'City', type: 'text' }])
			const chennai = await addRecord(page, cities, { city: 'Chennai' })
			const options = (values: string[]) => ({ options: values.map((value) => ({ value })) })
			const table = await createTable(page, 'Ledger', module, [
				{ name: 'Code', type: 'text', required: true, unique: true },
				{ name: 'Note', type: 'longText' },
				{ name: 'Share', type: 'number' },
				{ name: 'Count', type: 'wholeNumber' },
				{ name: 'Price', type: 'currency' },
				{ name: 'Rate', type: 'percent' },
				{ name: 'Active', type: 'yesNo' },
				{ name: 'Since', type: 'date' },
				{ name: 'Seen', type: 'dateTime' },
				{ name: 'Region', type: 'singleChoice', settings: options(['North', 'South']) },
				{ name: 'Tags', type: 'multipleChoice', settings: options(['Local', 'Bulk']) },
				{ name: 'Email', type: 'email' },
				{ name: 'Phone', type: 'phone' },
				{ name: 'Site', type: 'url' },
				{ name: 'City', type: 'link', settings: { linkTableId: cities.id } }
			])
			await addRecord(page, table, {
				code: '00042',
				note: 'Line 1\nLine 2, with "quotes"',
				share: 0.123456789012345,
				count: 9007199254740991,
				price: 1234567.5,
				rate: 12.345,
				active: true,
				since: '2019-03-12',
				seen: '2026-03-15T10:30:05.000Z',
				region: 'North',
				tags: ['Local', 'Bulk'],
				email: 'ops@acme.in',
				phone: '+91 98000 40000',
				site: 'https://acme.in/a?b=1',
				city: chennai.id
			})
			await addRecord(page, table, { code: 'R2', share: 1e-20, count: -12, price: 0.5, rate: 0.001, active: false, since: '2026-01-01', seen: '2026-01-01T00:00:00.000Z' })
			await addRecord(page, table, { code: 'R3' })
			const before = (await recordsOf(page, table)).map(({ values }) => values)

			await openTable(page, table)
			await page.getByRole('button', { name: 'Export' }).click()
			const downloading = page.waitForEvent('download')
			await page.getByRole('menuitem', { name: format === 'csv' ? 'CSV (.csv)' : 'Excel (.xlsx)' }).click()
			const exported = await (await downloading).path()

			await page.getByRole('link', { name: 'Import' }).click()
			await page.getByLabel('Excel or CSV file').setInputFiles({ name: `ledger.${format}`, mimeType: format === 'csv' ? 'text/csv' : 'application/octet-stream', buffer: readFileSync(exported) })
			await page.getByRole('radio', { name: 'Update rows that match' }).check()
			await page.getByRole('combobox', { name: 'Match on' }).selectOption({ label: 'Code' })
			await page.getByRole('button', { name: 'Check (dry run)' }).click()
			await expect(page.getByRole('region', { name: 'Dry run' })).toContainText('Dry run: 0 to add, 0 to update, 3 unchanged, 0 unmatched, 0 failed')
			await page.getByRole('button', { name: 'Import', exact: true }).click()
			await expect(page.getByRole('region', { name: 'Import result' })).toContainText('Imported: 0 added, 0 updated, 3 unchanged')
			expect((await recordsOf(page, table)).map(({ values }) => values)).toEqual(before)
			await context.close()
		})

	test('Requirement: Import from Excel — a cell Excel shows as 12.5% imports as 12.5%', async ({ page }) => {
		const table = await createTable(page, 'Rates', `Round ${unique()}`, [
			{ name: 'Code', type: 'text' },
			{ name: 'Rate', type: 'percent' }
		])
		await openTable(page, table)
		await page.getByRole('link', { name: 'Import' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(
			xlsxFile('rates.xlsx', [
				['Code', 'Rate'],
				['A', { t: 'n', v: 0.125, z: '0.0%' }],
				['B', { t: 'n', v: 0.07, z: '0%' }],
				['C', { t: 'n', v: 1, z: '0%' }]
			])
		)
		await page.getByRole('button', { name: 'Import', exact: true }).click()
		await expect(page.getByRole('region', { name: 'Import result' })).toContainText('Imported: 3 added')
		expect((await recordsOf(page, table)).map(({ values }) => [values.code, values.rate])).toEqual([
			['A', 12.5],
			['B', 7],
			['C', 100]
		])
	})
})

test.describe('Requirement: Import into an existing table', () => {
	test('Scenario: Update prices', async ({ page }) => {
		const table = await createTable(page, 'Products', `Stores ${unique()}`, [
			{ name: 'Code', type: 'text', required: true, unique: true },
			{ name: 'Product', type: 'text' },
			{ name: 'Price', type: 'currency' }
		])
		for (const [code, product, price] of [
			['P1', 'Pump', 100],
			['P2', 'Valve', 50],
			['P3', 'Pipe', 10]
		])
			await addRecord(page, table, { code, product, price })
		await openTable(page, table)
		await page.getByRole('link', { name: 'Import' }).click()
		await page.getByLabel('Excel or CSV file').setInputFiles(
			xlsxFile('prices.xlsx', [
				['Code', 'Price'],
				['P1', 120],
				['P2', null],
				['P9', 75]
			])
		)
		await expect(page.getByRole('combobox', { name: /^Code/ }).locator('option:checked')).toHaveText('Into Code (Text)')
		await expect(page.getByRole('combobox', { name: /^Price/ }).locator('option:checked')).toHaveText('Into Price (Currency)')
		await page.getByRole('radio', { name: 'Update rows that match' }).check()
		await page.getByRole('combobox', { name: 'Match on' }).selectOption({ label: 'Code' })

		await page.getByRole('button', { name: 'Check (dry run)' }).click()
		await expect(page.getByRole('region', { name: 'Dry run' })).toContainText('Dry run: 0 to add, 1 to update, 1 unchanged, 1 unmatched, 0 failed')
		expect((await recordsOf(page, table)).map(({ values }) => values.price)).toEqual([100, 50, 10])
		await page.getByRole('button', { name: 'Import', exact: true }).click()

		await expect(page.getByRole('region', { name: 'Import result' })).toContainText('Imported: 0 added, 1 updated, 1 unchanged, 1 unmatched, 0 failed')
		await expect(page.getByRole('list', { name: 'Rows with no match' }).getByRole('listitem')).toHaveText(['Row 4: no record with Code “P9”'])
		expect((await recordsOf(page, table)).map(({ values }) => values)).toEqual([
			{ code: 'P1', product: 'Pump', price: 120 },
			{ code: 'P2', product: 'Valve', price: 50 },
			{ code: 'P3', product: 'Pipe', price: 10 }
		])
	})
})

test.describe('Requirement: Change a table without losing data', () => {
	test('Requirement: Change a table without losing data — a double-clicked Add column adds it once, with no error', async ({ page }) => {
		const table = await createTable(page, 'Products', `Stores ${unique()}`, [{ name: 'Code', type: 'text' }])
		await page.goto(`/tables/${table.id}/columns`)
		await page.getByRole('textbox', { name: 'New column name' }).fill('Extra')
		await page.getByRole('button', { name: 'Add column' }).dblclick()

		await expect(page.getByRole('list', { name: 'Columns' }).getByRole('listitem', { name: 'Column Extra' })).toHaveCount(1)
		await page.waitForTimeout(300)
		await expect(page.getByRole('alert')).toHaveCount(0)
		const meta = (await (await page.request.get(`/api/tables/${table.id}`)).json()) as Json
		expect(meta.columns.map(({ name }: Json) => name)).toEqual(['Code', 'Extra'])
	})

	test("Scenario: Change a column's type — when every value converts, the count is still shown first", async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			{ name: 'Name', type: 'text', required: true },
			{ name: 'Rating', type: 'text' }
		])
		for (const [name, rating] of [
			['Acme', '4'],
			['Balaji', '5'],
			['Kovai', '3']
		])
			await addRecord(page, table, { name, rating })
		await page.goto(`/tables/${table.id}/columns`)
		const rating = page.getByRole('listitem', { name: 'Column Rating' })
		await rating.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Whole number' })
		await rating.getByRole('button', { name: 'Save Rating' }).click()

		const dialog = page.getByRole('alertdialog')
		await expect(dialog.getByRole('heading')).toHaveText('Change Rating to Whole number?')
		await expect(dialog.getByText(/convert/)).toHaveText('All 3 values will convert.')
		// Nothing changes until I say so.
		expect((await recordsOf(page, table)).map(({ values }) => values.rating)).toEqual(['4', '5', '3'])
		await dialog.getByRole('button', { name: 'Change to Whole number' }).click()
		await expect(page.getByRole('status')).toHaveText('Changed Rating: 3 converted')
		expect((await recordsOf(page, table)).map(({ values }) => values.rating)).toEqual([4, 5, 3])
	})

	test("Scenario: Change a column's type", async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			{ name: 'Name', type: 'text', required: true },
			{ name: 'Rating', type: 'text' }
		])
		for (const [name, rating] of [
			['Acme', '4'],
			['Balaji', 'n/a'],
			['Kovai', '5'],
			['Madurai', 'n/a']
		])
			await addRecord(page, table, { name, rating })
		await page.goto(`/tables/${table.id}/columns`)
		const rating = page.getByRole('listitem', { name: 'Column Rating' })

		await rating.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Whole number' })
		await rating.getByRole('button', { name: 'Save Rating' }).click()

		const dialog = page.getByRole('alertdialog')
		await expect(dialog.getByRole('heading')).toHaveText('Change Rating to Whole number?')
		await expect(dialog.getByText(/will convert/)).toHaveText(
			"2 values will convert. 2 won't convert; they will be kept as they are and flagged, for you to fix."
		)
		await expect(dialog.getByRole('list', { name: "Values that won't convert" }).getByRole('listitem')).toHaveText([
			'Balaji: “n/a” is not a whole number',
			'Madurai: “n/a” is not a whole number'
		])
		// Cancel changes nothing, and the type picker shows the column's type again.
		await dialog.getByRole('button', { name: 'Cancel' }).click()
		await expect(rating.getByRole('button', { name: 'Save Rating' })).toBeFocused()
		await page.waitForTimeout(700)
		await expect(rating.getByRole('button', { name: 'Save Rating' })).toBeFocused()
		expect((await recordsOf(page, table)).map(({ values }) => values.rating)).toEqual(['4', 'n/a', '5', 'n/a'])
		await expect(rating.getByRole('combobox', { name: 'Type' }).locator('option:checked')).toHaveText('Text')

		await rating.getByRole('combobox', { name: 'Type' }).selectOption({ label: 'Whole number' })
		await rating.getByRole('button', { name: 'Save Rating' }).click()
		await page.getByRole('button', { name: 'Change and keep 2 flagged' }).click()

		await expect(page.getByRole('status')).toHaveText('Changed Rating: 2 converted, 2 kept and flagged')
		await openTable(page, table)
		expect(await shown(page)).toEqual([
			['Acme', '4'],
			['Balaji', 'n/a'],
			['Kovai', '5'],
			['Madurai', 'n/a']
		])
		await expect(cell(page, 2, 2)).toHaveAttribute('aria-invalid', 'true')
		await expect(cell(page, 2, 2)).toHaveAccessibleDescription("Doesn't fit Whole number; kept as typed")
		await expect(cell(page, 1, 2)).not.toHaveAttribute('aria-invalid')
	})

	test('Requirement: Change a table without losing data — rename keeps the data; remove names what is lost', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 4, active: true })
		await page.goto(`/tables/${table.id}/columns`)

		const rating = page.getByRole('listitem', { name: 'Column Rating' })
		await rating.getByRole('textbox', { name: 'Column name' }).fill('Score')
		await rating.getByRole('button', { name: 'Save Rating' }).click()
		await expect(page.getByRole('listitem', { name: 'Column Score' })).toBeVisible()
		await page.getByRole('button', { name: 'Remove Score' }).click()

		const dialog = page.getByRole('alertdialog')
		await expect(dialog.getByRole('heading')).toHaveText('Remove Score?')
		await expect(dialog.getByText(/will be lost/)).toHaveText("Its 1 value will be lost. This can't be undone.")
		await expect(dialog.getByRole('button', { name: 'Remove Score' })).toBeDisabled()
		await dialog.getByRole('textbox', { name: 'Type Score to confirm' }).fill('Score')
		await dialog.getByRole('button', { name: 'Remove Score' }).click()

		await expect(page.getByRole('status')).toHaveText('Removed Score and its 1 value')
		expect((await recordsOf(page, table))[0].values).toEqual({ name: 'Acme', active: true })
	})
})

test.describe('Requirement: Edit like a spreadsheet', () => {
	test('Scenario: Paste from Excel', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'])
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [...suppliers, { name: 'City', type: 'text' }])
		await addRecord(page, table, { name: 'Acme' })
		await addRecord(page, table, { name: 'Balaji' })
		await openTable(page, table)

		// A 3×4 range, as Excel puts it on the clipboard; "lots" isn't a whole number.
		await page.evaluate(() =>
			navigator.clipboard.writeText('Acme Traders\t4\tYes\tChennai\r\nSri Balaji Steels\tlots\tNo\tCoimbatore\r\nKovai Pumps\t5\tYes\tCoimbatore\r\n')
		)
		await cell(page, 1, 1).click()
		await page.keyboard.press('ControlOrMeta+v')

		// It runs past the last row: I'm asked first.
		const dialog = page.getByRole('alertdialog')
		await expect(dialog.getByRole('heading')).toHaveText('Add 1 row?')
		await dialog.getByRole('button', { name: 'Add 1 row' }).click()

		await expect.poll(() => shown(page)).toEqual([
			['Acme Traders', '4', 'Yes', 'Chennai'],
			['Sri Balaji Steels', 'lots', 'No', 'Coimbatore'],
			['Kovai Pumps', '5', 'Yes', 'Coimbatore']
		])
		await expect(cell(page, 2, 2)).toHaveAttribute('aria-invalid', 'true')
		await expect
			.poll(async () => (await recordsOf(page, table)).map(({ values, flagged }) => [values.name, values.rating, flagged.rating ?? null]))
			.toEqual([
				['Acme Traders', 4, null],
				['Sri Balaji Steels', null, 'lots'],
				['Kovai Pumps', 5, null]
			])
	})

	test('Scenario: Undo — undoing a paste removes the rows it added', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'])
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 1 })
		await openTable(page, table)
		// Three rows from row 1: one existing, one new and complete, one new without its required Name.
		await page.evaluate(() => navigator.clipboard.writeText('Acme Traders\t4\r\nKovai Pumps\t5\r\n\t7\r\n'))
		await cell(page, 1, 1).click()
		await page.keyboard.press('ControlOrMeta+v')
		await page.getByRole('alertdialog').getByRole('button', { name: 'Add 2 rows' }).click()
		await expect.poll(async () => (await recordsOf(page, table)).map(({ values }) => [values.name, values.rating])).toEqual([
			['Acme Traders', 4],
			['Kovai Pumps', 5]
		])
		await expect(grid(page).getByRole('row')).toHaveCount(4)

		await cell(page, 1, 1).click()
		await page.keyboard.press('ControlOrMeta+z')
		// Back as it was: the existing row's values, and neither added row.
		await expect(grid(page).getByRole('row')).toHaveCount(2)
		await expect.poll(() => shown(page)).toEqual([['Acme', '1', '']])
		await expect.poll(async () => (await recordsOf(page, table)).map(({ values }) => [values.name, values.rating])).toEqual([['Acme', 1]])
	})

	test('Scenario: Paste from Excel — copying a range gives Excel its cells', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'])
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 4, active: true })
		await addRecord(page, table, { name: 'Balaji, "Steels"', rating: 5, active: false })
		await openTable(page, table)

		await cell(page, 1, 1).click()
		await page.keyboard.press('Shift+ArrowDown')
		await page.keyboard.press('Shift+ArrowRight')
		await page.keyboard.press('ControlOrMeta+c')

		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Acme\t4\n"Balaji, ""Steels"""\t5')
	})

	test('Scenario: Undo', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 4 })
		await openTable(page, table)

		await cell(page, 1, 2).click()
		await page.keyboard.type('5')
		await page.keyboard.press('Enter')
		await expect.poll(async () => (await recordsOf(page, table))[0].values.rating).toBe(5)
		await page.keyboard.press('ControlOrMeta+z')

		await expect(cell(page, 1, 2)).toHaveText('4')
		await expect.poll(async () => (await recordsOf(page, table))[0].values.rating).toBe(4)
	})

	test('Requirement: Edit like a spreadsheet — the keyboard, and adding rows', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [...suppliers, { name: 'Since', type: 'date' }])
		await addRecord(page, table, { name: 'Acme', rating: 4 })
		await openTable(page, table)
		const focused = (target: Locator) => expect(target).toBeFocused()

		await cell(page, 1, 1).click()
		await page.keyboard.press('ArrowRight')
		await focused(cell(page, 1, 2))
		// Typing replaces; Escape cancels.
		await page.keyboard.type('9')
		await page.keyboard.press('Escape')
		await expect(cell(page, 1, 2)).toHaveText('4')
		await focused(cell(page, 1, 2))
		// Enter edits, keeping the value.
		await page.keyboard.press('Enter')
		await expect(page.getByRole('textbox', { name: 'Rating, row 1' })).toHaveValue('4')
		await page.keyboard.press('Escape')
		// Space ticks Yes/No.
		await page.keyboard.press('ArrowRight')
		await page.keyboard.press('Space')
		await expect(cell(page, 1, 3)).toHaveText('Yes')
		// A date typed the Indian way.
		await page.keyboard.press('Tab')
		await page.keyboard.type('12/03/2019')
		await page.keyboard.press('Enter')
		await expect(cell(page, 1, 4)).toHaveText('12/03/2019')
		// Add a row at the bottom: it is saved once its required Name is there.
		await page.getByRole('button', { name: 'Add row' }).click()
		await expect(page.getByRole('textbox', { name: 'Name, row 2' })).toBeFocused()
		await page.keyboard.type('Balaji')
		await page.keyboard.press('Tab')
		await page.keyboard.type('5')
		await page.keyboard.press('Enter')
		await expect
			.poll(async () => (await recordsOf(page, table)).map(({ values }) => [values.name, values.rating, values.active, values.since]))
			.toEqual([
				['Acme', 4, true, '2019-03-12'],
				['Balaji', 5, null, null]
			])
		// Space on the row number opens the form.
		await row(page, 1).getByRole('rowheader').focus()
		await page.keyboard.press('Space')
		await expect(page.getByRole('dialog', { name: 'Acme' })).toBeVisible()
	})

	test('Requirement: Edit like a spreadsheet — a double-clicked Add row adds one row, ready to type in', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme' })
		await openTable(page, table)

		await page.getByRole('button', { name: 'Add row' }).dblclick()
		await expect(page.getByRole('textbox', { name: 'Name, row 2' })).toBeFocused()
		await page.keyboard.type('Kovai')
		await page.keyboard.press('Enter')
		await expect.poll(async () => (await recordsOf(page, table)).map(({ values }) => values.name)).toEqual(['Acme', 'Kovai'])
		// One row was added, not two.
		await expect(grid(page).getByRole('row')).toHaveCount(3)
	})

	test('Requirement: Edit like a spreadsheet — a choice picker starts on the current value, and one key acts once', async ({ page }) => {
		const options = (values: string[]) => ({ options: values.map((value) => ({ value })) })
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			{ name: 'Name', type: 'text', required: true },
			{ name: 'Region', type: 'singleChoice', settings: options(['North', 'South', 'West']) },
			{ name: 'Tags', type: 'multipleChoice', settings: options(['Local', 'Import', 'Bulk']) }
		])
		await addRecord(page, table, { name: 'Acme', region: 'North', tags: ['Bulk'] })
		await addRecord(page, table, { name: 'Kovai', region: 'South' })
		await openTable(page, table)
		const regions = async () => (await recordsOf(page, table)).map(({ values }) => values.region)
		const picker = page.getByRole('listbox')

		// Enter opens the picker on the current value; Enter again keeps it and moves down, and nothing else opens.
		await cell(page, 1, 2).click()
		await page.keyboard.press('Enter')
		await expect(picker.getByRole('option', { selected: true })).toHaveText('North')
		await page.keyboard.press('Enter')
		await expect(picker).toHaveCount(0)
		await expect(cell(page, 2, 2)).toBeFocused()
		await page.waitForTimeout(300)
		await expect(picker).toHaveCount(0)
		expect(await regions()).toEqual(['North', 'South'])

		// Typed straight after Enter, the letters search the options; they never join the old value.
		await page.keyboard.press('ArrowUp')
		await page.keyboard.press('Enter')
		await page.keyboard.type('We')
		await page.keyboard.press('Enter')
		await expect(cell(page, 1, 2)).toHaveText('West')
		await expect.poll(regions).toEqual(['West', 'South'])

		// Typing on the cell opens the picker with that letter as the search.
		await expect(cell(page, 2, 2)).toBeFocused()
		await page.keyboard.type('n')
		await expect(page.getByRole('combobox', { name: 'Region, row 2' })).toHaveValue('n')
		await page.keyboard.press('Enter')
		await expect.poll(regions).toEqual(['West', 'North'])

		// A value kept as typed isn't lost to Enter, Enter.
		await page.request.patch(`${table.path}/2`, { data: { flagged: { region: 'Nort' } } })
		await openTable(page, table)
		await cell(page, 2, 2).click()
		await page.keyboard.press('Enter')
		await expect(picker.getByRole('option', { selected: true })).toHaveText('Keep “Nort”')
		await page.keyboard.press('Enter')
		await page.waitForTimeout(300)
		expect((await recordsOf(page, table))[1].flagged).toEqual({ region: 'Nort' })

		// Multiple choice: Enter ticks, Tab saves what is ticked.
		await cell(page, 1, 3).click()
		await page.keyboard.press('Enter')
		await expect(picker.getByRole('option', { selected: true })).toHaveText('Bulk')
		await page.keyboard.type('Loc')
		await page.keyboard.press('Enter')
		await page.keyboard.press('Tab')
		await expect(picker).toHaveCount(0)
		await expect.poll(async () => (await recordsOf(page, table))[0].values.tags).toEqual(['Bulk', 'Local'])
	})
})

test.describe("Requirement: Saves never overwrite someone else's change", () => {
	test('Scenario: Two people edit one record', async ({ page, browser }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		const acme = await addRecord(page, table, { name: 'Acme', rating: 4 })
		await openTable(page, table)

		// Sam changes the rating after I loaded the table.
		const sam = await browser.newPage({ baseURL: process.env.E2E_BASE_URL })
		const samsEmail = await signUp(sam, uniqueEmail('sam'))
		await sam.request.patch(`${table.path}/${acme.id}`, { data: { values: { rating: 3 }, version: acme.version } })
		await sam.close()

		await cell(page, 1, 2).click()
		await page.keyboard.type('5')
		await page.keyboard.press('Enter')

		const conflict = page.getByRole('alert').filter({ hasText: 'Rating of' })
		await expect(conflict).toContainText(`Rating of “Acme”: ${samsEmail} changed it to 3; you typed 5.`)
		await expect(cell(page, 1, 2)).toHaveText('3You: 5')
		expect((await recordsOf(page, table))[0].values.rating).toBe(3)
		await conflict.getByRole('button', { name: 'Keep mine' }).click()

		await expect(conflict).toHaveCount(0)
		await expect(cell(page, 1, 2)).toHaveText('5')
		await expect.poll(async () => (await recordsOf(page, table))[0].values.rating).toBe(5)
	})
})

test.describe('Requirement: Filter, sort, hide and search', () => {
	test('Scenario: Arrange a table', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [...suppliers, { name: 'Phone', type: 'phone' }])
		for (const [name, rating, active] of [
			['Acme', 4, true],
			['Balaji', 5, true],
			['Kovai', 5, false],
			['Madurai', 3, true],
			['Salem', 4, true]
		] as const)
			await addRecord(page, table, { name, rating, active, phone: '+91 44 2345 6789' })
		await openTable(page, table)

		await page.getByRole('button', { name: 'Filter' }).click()
		await page.getByRole('button', { name: 'Add condition' }).click()
		const condition = page.getByRole('group', { name: 'Condition 1' })
		await condition.getByRole('combobox', { name: 'Column' }).selectOption({ label: 'Active' })
		await condition.getByRole('combobox', { name: 'Condition' }).selectOption({ label: 'is yes' })
		await page.keyboard.press('Escape')
		await page.getByRole('button', { name: 'Sort' }).click()
		await page.getByRole('button', { name: 'Add sort' }).click()
		await page.getByRole('group', { name: 'Sort level 1' }).getByRole('combobox', { name: 'Sort column' }).selectOption({ label: 'Rating' })
		await page.getByRole('group', { name: 'Sort level 1' }).getByRole('combobox', { name: 'Direction' }).selectOption({ label: 'Descending' })
		await page.getByRole('button', { name: 'Add sort' }).click()
		await page.getByRole('group', { name: 'Sort level 2' }).getByRole('combobox', { name: 'Sort column' }).selectOption({ label: 'Name' })
		await page.keyboard.press('Escape')
		await page.getByRole('button', { name: 'Hide fields' }).click()
		await page.getByRole('checkbox', { name: 'Phone' }).uncheck()
		await page.keyboard.press('Escape')

		const check = async () => {
			await expect(columnNames(page)).toHaveText(['Row#', 'Name *', 'Rating', 'Active'])
			await expect.poll(() => shown(page)).toEqual([
				['Balaji', '5', 'Yes'],
				['Acme', '4', 'Yes'],
				['Salem', '4', 'Yes'],
				['Madurai', '3', 'Yes']
			])
			await expect(page.getByText('4 rows', { exact: true })).toBeVisible()
			await expect(page.getByRole('button', { name: 'Active is yes' })).toBeVisible()
			await expect(page.getByRole('button', { name: 'Sorted by Rating ↓, then Name' })).toBeVisible()
		}
		await check()
		// The same when I come back.
		await page.waitForTimeout(500)
		await page.goto('/')
		await openTable(page, table)
		await check()
		// Search.
		await page.getByRole('textbox', { name: 'Search' }).fill('madu')
		await expect.poll(() => shown(page)).toEqual([['Madurai', '3', 'Yes']])
	})

	test('Requirement: Filter, sort, hide and search — move and resize columns, remembered', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 4, active: true })
		await openTable(page, table)
		const header = (name: string) => page.getByRole('columnheader').filter({ hasText: name })

		await page.getByRole('button', { name: 'Rating column options' }).click()
		await page.getByRole('menuitem', { name: 'Move left' }).click()
		const before = (await header('Name').boundingBox())!.width
		await page.getByRole('button', { name: 'Name column options' }).click()
		await page.getByRole('menuitem', { name: 'Wider' }).click()

		await expect(columnNames(page)).toHaveText(['Row#', 'Rating', 'Name *', 'Active'])
		await expect.poll(async () => (await header('Name').boundingBox())!.width).toBe(before + 40)
		await page.waitForTimeout(500)
		await page.reload()
		await expect(columnNames(page)).toHaveText(['Row#', 'Rating', 'Name *', 'Active'])
		expect((await header('Name').boundingBox())!.width).toBe(before + 40)
	})
})

test.describe('Requirement: A form for every record', () => {
	test('Scenario: Comment on a record', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 5 })
		await openTable(page, table)

		await row(page, 1).getByRole('rowheader').click()
		const form = page.getByRole('dialog', { name: 'Acme' })
		await form.getByRole('textbox', { name: 'Add a comment' }).fill('Called about delays')
		await form.getByRole('button', { name: 'Comment' }).click()

		// The timeline's own entries (each history entry lists its changes inside).
		const timeline = form.getByRole('list', { name: 'Comments and history' }).locator(':scope > li')
		await expect(timeline).toHaveCount(2)
		await expect(timeline.nth(0)).toContainText('Called about delays')
		await expect(timeline.nth(0)).toContainText(/@example\.com · \d{1,2} \w+ 20\d\d, \d{2}:\d{2}/)
		await expect(timeline.nth(1)).toContainText('Set Name Acme')
		await expect(timeline.nth(1)).toContainText('Set Rating 5')
	})

	test('Requirement: A form for every record — closing it returns the keyboard to what opened it', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 5 })
		await openTable(page, table)
		const settled = async (target: Locator) => {
			await expect(target).toBeFocused()
			await page.waitForTimeout(700)
			await expect(target).toBeFocused()
		}
		const opener = row(page, 1).getByRole('rowheader')

		// From the row number by keyboard, closed with Escape.
		await opener.focus()
		await page.keyboard.press('Enter')
		await expect(page.getByRole('dialog', { name: 'Acme' })).toBeVisible()
		await page.keyboard.press('Escape')
		await settled(opener)
		// From the row number by mouse, closed with the Close button.
		await opener.click()
		await page.getByRole('dialog', { name: 'Acme' }).getByRole('button', { name: 'Close', exact: true }).first().click()
		await settled(opener)
		// New record, then Escape.
		const newRecord = page.getByRole('button', { name: 'New record' })
		await newRecord.click()
		await expect(page.getByRole('dialog', { name: /New record/ })).toBeVisible()
		await page.keyboard.press('Escape')
		await settled(newRecord)
	})

	test('Requirement: A form for every record — closing it with unsaved changes asks before anything is thrown away', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await addRecord(page, table, { name: 'Acme', rating: 5 })
		await openTable(page, table)
		await row(page, 1).getByRole('rowheader').click()
		const form = page.getByRole('dialog', { name: 'Acme' })
		await form.getByRole('textbox', { name: 'Rating' }).fill('lots')

		await page.keyboard.press('Escape')
		const ask = page.getByRole('alertdialog', { name: 'Discard your changes?' })
		await expect(ask).toBeVisible()
		await ask.getByRole('button', { name: 'Keep editing' }).click()
		await expect(ask).toHaveCount(0)
		await expect(form.getByRole('textbox', { name: 'Rating' })).toHaveValue('lots')
		// Back where I was, not at the top of the page.
		await expect(form.getByRole('textbox', { name: 'Rating' })).toBeFocused()
		await page.waitForTimeout(700)
		await expect(form.getByRole('textbox', { name: 'Rating' })).toBeFocused()

		await form.getByRole('button', { name: 'Close', exact: true }).last().click()
		await ask.getByRole('button', { name: 'Discard changes' }).click()
		await expect(form).toHaveCount(0)
		await expect(row(page, 1).getByRole('rowheader')).toBeFocused()
		expect((await recordsOf(page, table))[0].values.rating).toBe(5)
	})

	test('Requirement: A form for every record — one press, one effect: a double-click creates once and comments once', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, suppliers)
		await openTable(page, table)

		await page.getByRole('button', { name: 'New record' }).click()
		const create = page.getByRole('dialog', { name: /New record/ })
		await create.getByRole('textbox', { name: 'Name (required)' }).fill('Acme')
		await create.getByRole('button', { name: 'Create' }).dblclick()
		await expect(create).toHaveCount(0)
		await expect.poll(async () => (await recordsOf(page, table)).map(({ values }) => values.name)).toEqual(['Acme'])

		await row(page, 1).getByRole('rowheader').click()
		const form = page.getByRole('dialog', { name: 'Acme' })
		await form.getByRole('textbox', { name: 'Add a comment' }).fill('Called once')
		await form.getByRole('button', { name: 'Comment' }).dblclick()
		await expect(form.getByRole('textbox', { name: 'Add a comment' })).toHaveValue('')
		await page.waitForTimeout(300)
		const timeline = form.getByRole('list', { name: 'Comments and history' }).locator(':scope > li')
		await expect(timeline.filter({ hasText: 'Called once' })).toHaveCount(1)
	})

	test('Requirement: A form for every record — the right control and inline errors; it creates records too', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			...suppliers,
			{ name: 'City', type: 'singleChoice', settings: { options: [{ value: 'Chennai' }, { value: 'Madurai' }] } },
			{ name: 'Email', type: 'email' }
		])
		await openTable(page, table)

		await page.getByRole('button', { name: 'New record' }).click()
		const form = page.getByRole('dialog', { name: /New record/ })
		await form.getByRole('textbox', { name: 'Rating' }).fill('lots')
		await form.getByRole('textbox', { name: 'Email' }).fill('kovai@')
		await form.getByRole('button', { name: 'Create' }).click()

		await expect(form.getByRole('textbox', { name: 'Name (required)' })).toHaveAccessibleDescription('Name is required')
		await expect(form.getByRole('textbox', { name: 'Rating' })).toHaveAccessibleDescription('“lots” is not a whole number')
		await expect(form.getByRole('textbox', { name: 'Email' })).toHaveAccessibleDescription('“kovai@” is not an email address')
		await expect(form.getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true')

		await form.getByRole('textbox', { name: 'Name (required)' }).fill('Kovai Pumps')
		await form.getByRole('textbox', { name: 'Rating' }).fill('5')
		await form.getByRole('textbox', { name: 'Email' }).fill('kovai@pumps.in')
		await form.getByRole('switch', { name: 'Active' }).click()
		await form.getByRole('radio', { name: 'Madurai' }).check()
		await form.getByRole('button', { name: 'Create' }).click()

		await expect(form).toHaveCount(0)
		expect((await recordsOf(page, table))[0].values).toEqual({ name: 'Kovai Pumps', rating: 5, active: true, city: 'Madurai', email: 'kovai@pumps.in' })
		await expect(cell(page, 1, 4)).toHaveText('Madurai')
	})
})

test.describe('Requirement: Export', () => {
	test('Scenario: Export active suppliers', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			...suppliers,
			{ name: 'Since', type: 'date' },
			{ name: 'Price', type: 'currency' },
			{ name: 'Phone', type: 'phone' }
		])
		await addRecord(page, table, { name: 'Acme', rating: 4, active: true, since: '2019-03-12', price: 1200.5, phone: '044 2345' })
		await addRecord(page, table, { name: 'Kovai', rating: 5, active: false, since: '2021-07-01', price: 99, phone: '0422 1234' })
		await addRecord(page, table, { name: 'Salem', rating: 3, active: true, price: 10, phone: '0427 9876' })
		await page.request.put(`/api/tables/${table.id}/view`, {
			data: { filters: [{ column: 'active', op: 'isYes' }], sorts: [{ column: 'rating', direction: 'asc' }], hidden: ['phone'] }
		})
		await openTable(page, table)

		await page.getByRole('button', { name: 'Export' }).click()
		const downloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'Excel (.xlsx)' }).click()
		const download = await downloading
		const book = await readDownload(await download.path())
		const sheet = book.Sheets[book.SheetNames[0]]

		expect(download.suggestedFilename()).toMatch(/^Suppliers \d{4}-\d{2}-\d{2}\.xlsx$/)
		// As Excel shows the cells: the rows and columns I see, formatted by type.
		expect(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: null })).toEqual([
			['Name', 'Rating', 'Active', 'Since', 'Price'],
			['Salem', '3', 'TRUE', null, '₹10.00'],
			['Acme', '4', 'TRUE', '12-Mar-2019', '₹1,200.50']
		])
		// And typed: numbers are numbers, the tick a boolean.
		expect([sheet.B3.t, sheet.C3.t, sheet.D3.t, sheet.E3.v]).toEqual(['n', 'b', 'n', 1200.5])

		await page.getByRole('button', { name: 'Export' }).click()
		const csvDownloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'CSV (.csv)' }).click()
		expect(readFileSync(await (await csvDownloading).path(), 'utf8')).toBe(
			// D78: plain exact numbers; the currency symbol and grouping belong to the .xlsx format.
			'Name,Rating,Active,Since,Price\r\nSalem,3,Yes,,10\r\nAcme,4,Yes,12/03/2019,1200.5\r\n'
		)
	})

	test('Requirement: Export — a kept value is exported exactly as the grid shows it', async ({ page }) => {
		const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
			...suppliers,
			{ name: 'Since', type: 'date' },
			{ name: 'Share', type: 'number' }
		])
		const response = await page.request.post(table.path, {
			data: { values: { name: 'Acme', share: 0.123456789012345 }, flagged: { rating: 'four', active: 'maybe', since: 'soon' } }
		})
		expect(response.status()).toBe(201)
		await openTable(page, table)
		await expect(cell(page, 1, 2)).toHaveText('four')

		await page.getByRole('button', { name: 'Export' }).click()
		const downloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'Excel (.xlsx)' }).click()
		const sheet = (await readDownload(await (await downloading).path())).Sheets.Suppliers
		expect(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null })).toEqual([
			['Name', 'Rating', 'Active', 'Since', 'Share'],
			['Acme', 'four', 'maybe', 'soon', 0.123456789012345]
		])
		expect([sheet.B2.t, sheet.C2.t, sheet.D2.t]).toEqual(['s', 's', 's'])

		await page.getByRole('button', { name: 'Export' }).click()
		const csvDownloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'CSV (.csv)' }).click()
		expect(readFileSync(await (await csvDownloading).path(), 'utf8')).toBe('Name,Rating,Active,Since,Share\r\nAcme,four,maybe,soon,0.123456789012345\r\n')
	})
})

test.describe('D78: exports and entry keep exact values', () => {
	test('Requirement: Export — numbers are exported exactly, not at display precision (D78)', async ({ page }) => {
		const table = await createTable(page, 'Figures', `Finance ${unique()}`, [
			{ name: 'Name', type: 'text' },
			{ name: 'Value', type: 'number' },
			{ name: 'Rate', type: 'percent' }
		])
		for (const [name, value, rate] of [
			['a', '0.123456789012345', '12.3456789012345'],
			['b', '1e-20', '0.000000001'],
			['c', '1234567890123.45', '100']
		])
			expect((await page.request.post(table.path, { data: { values: { name, value, rate } } })).status()).toBe(201)
		await openTable(page, table)

		await page.getByRole('button', { name: 'Export' }).click()
		const csvDownloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'CSV (.csv)' }).click()
		expect(readFileSync(await (await csvDownloading).path(), 'utf8')).toBe(
			'Name,Value,Rate\r\na,0.123456789012345,12.3456789012345\r\nb,0.00000000000000000001,0.000000001\r\nc,1234567890123.45,100\r\n'
		)
		await page.getByRole('button', { name: 'Export' }).click()
		const downloading = page.waitForEvent('download')
		await page.getByRole('menuitem', { name: 'Excel (.xlsx)' }).click()
		const sheet = (await readDownload(await (await downloading).path())).Sheets.Figures
		// The cells hold the exact values; formats only change how Excel shows them.
		expect([sheet.B2.v, sheet.B3.v, sheet.B4.v, sheet.C2.v, sheet.C3.v]).toEqual([0.123456789012345, 1e-20, 1234567890123.45, 0.123456789012345, 1e-11])
	})

	test('Rules at a glance — a number too small to keep is flagged when typed, pasted or entered in the form (D78)', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write'])
		const table = await createTable(page, 'Figures', `Finance ${unique()}`, [
			{ name: 'Name', type: 'text' },
			{ name: 'Value', type: 'number' }
		])
		await addRecord(page, table, { name: 'a' })
		await addRecord(page, table, { name: 'b' })
		await addRecord(page, table, { name: 'c' })
		await openTable(page, table)
		// Typed.
		await cell(page, 1, 2).click()
		await page.keyboard.type('1e-400')
		await page.keyboard.press('Enter')
		// Pasted.
		await page.evaluate(() => navigator.clipboard.writeText('1e-400'))
		await cell(page, 2, 2).click()
		await page.keyboard.press('ControlOrMeta+v')
		// In the form.
		await row(page, 3).getByRole('rowheader').click()
		const form = page.getByRole('dialog', { name: 'c' })
		await form.getByRole('textbox', { name: 'Value' }).fill('1e-400')
		await form.getByRole('button', { name: 'Save' }).click()
		await expect(form.getByRole('textbox', { name: 'Value' })).toHaveAccessibleDescription('“1e-400” is too small to keep exactly')
		await page.keyboard.press('Escape')
		await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes' }).click()

		await expect
			.poll(async () => (await recordsOf(page, table)).map(({ values, flagged }) => [values.value, flagged.value ?? null]))
			.toEqual([
				[null, '1e-400'],
				[null, '1e-400'],
				[null, null]
			])
		await expect(cell(page, 1, 2)).toHaveAttribute('aria-invalid', 'true')
	})
})

test.describe('Requirement: Screen readers can follow — tables', () => {
	for (const theme of ['light', 'dark'] as const)
		test(`Requirement: Screen readers can follow — automated accessibility check of tables (WCAG 2.2 AA, ${theme})`, async ({ browser }) => {
			const context = await browser.newContext({ baseURL: process.env.E2E_BASE_URL, colorScheme: theme })
			const page = await context.newPage()
			await signUp(page)
			await context.addCookies([{ name: 'theme', value: theme, url: process.env.E2E_BASE_URL! }])
			const table = await createTable(page, 'Suppliers', `Purchasing ${unique()}`, [
				...suppliers,
				{ name: 'City', type: 'singleChoice', settings: { options: [{ value: 'Chennai' }, { value: 'Madurai' }] } }
			])
			await addRecord(page, table, { name: 'Acme', rating: 4, active: true, city: 'Chennai' })
			await page.request.post(table.path, { data: { values: { name: 'Kovai' }, flagged: { rating: 'n/a' } } })
			const scan = async (what: string) => {
				// Once panels have finished sliding and fading in.
				await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
				const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
				expect(violations.map(({ id, nodes }) => `${what}: ${id} (${nodes.length}) ${nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([])
			}

			await openTable(page, table)
			await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/)
			await scan('grid')
			await cell(page, 1, 4).click()
			await page.keyboard.press('Enter')
			await expect(page.getByRole('listbox')).toBeVisible()
			await scan('choice picker')
			await page.keyboard.press('Escape')
			await row(page, 1).getByRole('rowheader').click()
			await expect(page.getByRole('dialog', { name: 'Acme' })).toBeVisible()
			await scan('form')
			await page.goto('/tables/new')
			await scan('designer')
			// The upload review: sample values and how many fit, under each column.
			await page.getByRole('tab', { name: 'Upload a file' }).click()
			await page.getByLabel('Excel or CSV file').setInputFiles(
				xlsxFile('suppliers.xlsx', [['Name', 'Rating', 'Phone'], ...Array.from({ length: 30 }, (_, n) => [`Supplier ${n}`, n === 3 ? 'n/a' : n, `+91 98000 ${40000 + n}`])])
			)
			await expect(page.getByText("1 of 30 values don't fit")).toBeVisible()
			await scan('upload review')
			await page.goto(`/tables/${table.id}/columns`)
			await scan('columns')
			await context.close()
		})
})

// Stars (change 06) are unaffected; this file only needs the password for sign-in helpers.
void PASSWORD
