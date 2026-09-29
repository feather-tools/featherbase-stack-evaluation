import { describe, expect, test } from 'bun:test'
import * as XLSX from 'xlsx'
import { readWorkbook } from '../../src/web/tables/spreadsheet'

// Change 07: what the browser takes from a spreadsheet file before anything parses it.

const fileOf = (cells: XLSX.CellObject[]) => {
	const sheet: XLSX.WorkSheet = { '!ref': `A1:A${cells.length}` }
	cells.forEach((cell, index) => (sheet[`A${index + 1}`] = cell))
	const book = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(book, sheet, 'Sheet1')
	return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'times.xlsx')
}

describe('Requirement: Import from Excel', () => {
	test('Requirement: Import from Excel — a date-time cell arrives as the time the sheet shows (F8)', async () => {
		const day = (Date.UTC(2026, 2, 1) - Date.UTC(1899, 11, 30)) / 86400000
		const quarters = Array.from({ length: 96 }, (_, k) => k)
		const [sheet] = await readWorkbook(fileOf(quarters.map((k) => ({ t: 'n', v: Number((day + k / 96).toPrecision(15)), z: 'dd/mm/yyyy hh:mm' }))))
		const pad = (n: number) => String(n).padStart(2, '0')
		const expected = quarters.map((k) => (k ? `2026-03-01T${pad(Math.floor(k / 4))}:${pad((k % 4) * 15)}:00` : '2026-03-01'))
		expect(sheet.rows.map(([cell]) => cell)).toEqual(expected)
	})

	test("Requirement: Import from Excel — a number cell arrives with Excel's own 15 digits", async () => {
		const [sheet] = await readWorkbook(fileOf([{ t: 'n', v: 0.1 + 0.2 }, { t: 'n', v: 1234.5 }, { t: 'n', v: 9007199254740991 }]))
		expect(sheet.rows.map(([cell]) => cell)).toEqual([0.3, 1234.5, 9007199254740990])
	})
})
