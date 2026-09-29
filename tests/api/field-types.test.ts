import { describe, expect, test } from 'bun:test'
import { fieldTypes, inferType, registry, showTimesIn, wallClockText } from '../../src/shared/field-types'

// As on the server: date-times are read and shown in UTC unless a zone is given.
showTimesIn('UTC')

// Change 07: the one registry that parses typed, pasted and imported values.

const parse = (type: keyof typeof registry, raw: unknown, settings = {}) => {
	const parsed = registry[type].parse(raw, settings)
	return parsed.ok ? parsed.value : `✗ ${parsed.reason}`
}

describe('Requirement: Import from Excel', () => {
	test('Scenario: Import a supplier list — suggested types', () => {
		// 120 rows: the third column holds Yes/No; the fifth has three non-numbers.
		const rows = Array.from({ length: 120 }, (_, n) => [
			`Supplier ${n + 1}`,
			['Chennai', 'Coimbatore', 'Madurai'][n % 3],
			n % 4 ? 'Yes' : 'No',
			`0${4400 + n}`,
			[17, 42, 99].includes(n) ? 'n/a' : `${1000 + n}.5`
		])
		const column = (index: number) => inferType(rows.map((row) => row[index]))

		expect(column(0)).toEqual({ type: 'text', settings: {}, misfits: 0, total: 120 })
		expect(column(1)).toEqual({
			type: 'singleChoice',
			settings: { options: [{ value: 'Chennai' }, { value: 'Coimbatore' }, { value: 'Madurai' }] },
			misfits: 0,
			total: 120
		})
		expect(column(2)).toEqual({ type: 'yesNo', settings: {}, misfits: 0, total: 120 })
		// Leading zeros: kept as text, not numbers.
		expect(column(3).type).toBe('text')
		expect(column(4)).toEqual({ type: 'number', settings: {}, misfits: 3, total: 120 })
	})

	test('Requirement: Import from Excel — other suggestions', () => {
		expect(inferType(['12', '40', '7']).type).toBe('wholeNumber')
		expect(inferType(['₹1,200.50', '₹99']).type).toBe('currency')
		expect(inferType(['12%', '7.5 %']).type).toBe('percent')
		expect(inferType(['12/03/2019', '01/07/2021']).type).toBe('date')
		expect(inferType(['12/03/2019 10:30', '01/07/2021 09:00']).type).toBe('dateTime')
		expect(inferType(['ops@acme.in', 'sales@balaji.in']).type).toBe('email')
		expect(inferType(['https://acme.in', 'www.balaji.in']).type).toBe('url')
		expect(inferType(['+91 44 2345 6789', '044-2345 6789']).type).toBe('phone')
		expect(inferType(['1', '0', '1']).type).toBe('wholeNumber')
		expect(inferType(['', null, undefined]).type).toBe('text')
	})
})

describe('Rules at a glance: never lose or silently change a value', () => {
	test('Rules at a glance — phone numbers are suggested as Phone and never read as numbers', () => {
		const phones = Array.from({ length: 120 }, (_, n) => `+91 98000 ${String(40000 + n)}`)
		expect(inferType(phones)).toEqual({ type: 'phone', settings: {}, misfits: 0, total: 120 })
		expect(inferType(['+919800040000', '+919800040001']).type).toBe('phone')
		// A number type would rewrite how these read, so they don't fit one.
		expect(parse('wholeNumber', '+91 98000 40000')).toBe('✗ starts with + (use Phone for phone numbers)')
		expect(parse('number', '1 234')).toBe('✗ has spaces between digits (use Phone or Text)')
		expect(parse('wholeNumber', '00042')).toBe('✗ has leading zeros (use Text to keep them)')
		expect(parse('currency', '₹ 1,200')).toBe(1200)
		expect(parse('number', '0.5')).toBe(0.5)
		expect(parse('number', '-0.25')).toBe(-0.25)
	})

	test('Rules at a glance — numbers are kept exactly or refused, never rounded silently', () => {
		const tooPrecise = '✗ has more than 15 significant digits, so it can\'t be kept exactly'
		expect(parse('number', '12345678901234567.891')).toBe(tooPrecise)
		expect(parse('currency', '1234567890123456.78')).toBe(tooPrecise)
		expect(parse('percent', '1.0000000000000001%')).toBe(tooPrecise)
		expect(parse('number', '123456789012345')).toBe(123456789012345)
		expect(parse('number', '0.000123456789012345')).toBe(0.000123456789012345)
		expect(parse('number', '1500.000')).toBe(1500)
		// D78: underflow is refused wherever a value comes from; tiny normal numbers are kept.
		expect(parse('number', '1e-400')).toBe('✗ is too small to keep exactly')
		expect(parse('number', '1E-320')).toBe('✗ is too small to keep exactly')
		expect(parse('percent', '1e-400%')).toBe('✗ is too small to keep exactly')
		expect(parse('number', 5e-324)).toBe('✗ is too small to keep exactly')
		expect(parse('number', '1e-20')).toBe(1e-20)
		expect(parse('number', `0.${'0'.repeat(330)}1`)).toBe('✗ is too small to keep exactly')
		expect(parse('wholeNumber', `0.${'0'.repeat(330)}1`)).toBe('✗ is not a whole number')
		// Text limits count characters, not UTF-16 units: an emoji is one.
		expect(parse('text', '😀'.repeat(10000))).toBe('😀'.repeat(10000))
		expect(parse('text', '😀'.repeat(10001))).toBe('✗ is too long (at most 10,000 characters)')
		expect(registry.number.format(1e-20, {})).toBe('0.00000000000000000001')
		// Shown with every digit that was kept.
		expect(registry.number.format(0.123456789012345, {})).toBe('0.123456789012345')
		// D77: more decimals than the currency has is kept and flagged, never rounded.
		expect(parse('currency', '12.345')).toBe('✗ has more than 2 decimal places')
		expect(parse('currency', 'Rs. 1,20,000.505')).toBe('✗ has more than 2 decimal places')
		expect(parse('currency', '12.340')).toBe(12.34)
		expect(parse('currency', 12.345)).toBe('✗ has more than 2 decimal places')
	})
})

describe('D77: a value a type can\'t hold exactly is refused, never changed', () => {
	test('Rules at a glance — a date keeps no time of day, and a date and time keeps milliseconds', () => {
		const day = (Date.UTC(2026, 2, 15) - Date.UTC(1899, 11, 30)) / 86400000
		expect(parse('date', '15/03/2026 10:30')).toBe('✗ has a time of day (use Date & time)')
		expect(parse('date', day + 0.5)).toBe('✗ has a time of day (use Date & time)')
		expect(parse('date', '2026-03-15T00:00:00')).toBe('2026-03-15')
		expect(parse('date', day)).toBe('2026-03-15')
		expect(parse('dateTime', '2026-03-15T10:30:00.123')).toBe('2026-03-15T10:30:00.123Z')
		expect(parse('dateTime', '2026-03-15T10:30:00.1234Z')).toBe('✗ has more than millisecond precision')
		expect(parse('dateTime', '2026-03-15T10:30:00.1230Z')).toBe('2026-03-15T10:30:00.123Z')
	})

	test('Rules at a glance — Excel date-times keep the time the sheet shows (F8)', () => {
		const day = (Date.UTC(2026, 2, 1) - Date.UTC(1899, 11, 30)) / 86400000
		// Every quarter hour of a day, as Excel stores it: 15 significant digits.
		const wrong = Array.from({ length: 96 }, (_, k) => k)
			.map((k) => ({ k, got: parse('dateTime', Number((day + k / 96).toPrecision(15))) }))
			.filter(({ k, got }) => got !== new Date(Date.UTC(2026, 2, 1, 0, k * 15)).toISOString())
		expect(wrong).toEqual([])
	})
})

describe("Date & time in the viewer's time zone", () => {
	test("Rules at a glance — a date and time is read and shown in the viewer's time zone, never shifted", () => {
		const day = (Date.UTC(2026, 2, 15) - Date.UTC(1899, 11, 30)) / 86400000
		showTimesIn('Asia/Kolkata')
		try {
			expect(parse('dateTime', '15/03/2026 16:00')).toBe('2026-03-15T10:30:00.000Z')
			expect(parse('dateTime', '2026-03-15T16:00')).toBe('2026-03-15T10:30:00.000Z')
			expect(parse('dateTime', '2026-03-15T10:30:00Z')).toBe('2026-03-15T10:30:00.000Z')
			// An Excel cell showing 15/03/2026 16:00.
			expect(parse('dateTime', day + 16 / 24)).toBe('2026-03-15T10:30:00.000Z')
			expect(registry.dateTime.format('2026-03-15T10:30:00.000Z', {})).toBe('15/03/2026 16:00')
			expect(registry.dateTime.excel('2026-03-15T10:30:00.000Z', {})).toEqual({ t: 'n', v: day + 960 / 1440, z: 'dd-mmm-yyyy hh:mm' })
			expect(wallClockText('2026-03-15T10:30:00.000Z')).toBe('2026-03-15T16:00')
			// A zone given with the value wins: an import from a browser elsewhere.
			expect(registry.dateTime.parse('15/03/2026 16:00', {}, { timeZone: 'America/New_York' })).toEqual({ ok: true, value: '2026-03-15T20:00:00.000Z' })
		} finally {
			showTimesIn('UTC')
		}
		// The server says which zone it shows.
		expect(registry.dateTime.format('2026-03-15T10:30:00.000Z', {})).toBe('15/03/2026 10:30 UTC')
	})
})

describe('Requirement: Edit like a spreadsheet', () => {
	test('Requirement: Edit like a spreadsheet — one parser per type for typed and pasted values', () => {
		expect(parse('number', '1,234.50')).toBe(1234.5)
		expect(parse('number', '12,34,567')).toBe(1234567)
		expect(parse('number', '(12)')).toBe(-12)
		expect(parse('number', '1,5')).toBe(1.5)
		expect(parse('number', 'n/a')).toBe('✗ is not a number')
		expect(parse('wholeNumber', '1,200')).toBe(1200)
		expect(parse('wholeNumber', '1.5')).toBe('✗ is not a whole number')
		expect(parse('wholeNumber', '9007199254740993')).toBe('✗ is too large')
		expect(parse('currency', 'Rs. 1,20,000.50')).toBe(120000.5)
		expect(parse('percent', '12.5 %')).toBe(12.5)
		expect(parse('yesNo', 'Y')).toBe(true)
		expect(parse('yesNo', 'false')).toBe(false)
		expect(parse('yesNo', 'maybe')).toBe('✗ is not yes or no')
		expect(parse('date', '12/03/2019')).toBe('2019-03-12')
		expect(parse('date', '12/25/2020')).toBe('2020-12-25')
		expect(parse('date', '3 Mar 2021')).toBe('2021-03-03')
		expect(parse('date', 43831)).toBe('2020-01-01')
		expect(parse('date', '31/02/2020')).toBe('✗ is not a date (use DD/MM/YYYY)')
		expect(parse('dateTime', '12/03/2019 2:30 pm')).toBe('2019-03-12T14:30:00.000Z')
		const cities = { options: [{ value: 'Chennai' }, { value: 'Madurai' }] }
		expect(parse('singleChoice', 'chennai', cities)).toBe('Chennai')
		expect(parse('singleChoice', 'Salem', cities)).toBe('✗ is not one of the options')
		expect(parse('multipleChoice', 'madurai; Chennai, chennai', cities)).toEqual(['Madurai', 'Chennai'])
		expect(parse('email', 'mailto:ops@acme.in')).toBe('ops@acme.in')
		expect(parse('email', 'kovai@')).toBe('✗ is not an email address')
		expect(parse('url', 'acme.in/about')).toBe('https://acme.in/about')
		expect(parse('phone', '12')).toBe('✗ is not a phone number')
		expect(parse('text', 'two\nlines')).toBe('✗ has a line break (use Long text)')
		expect(parse('text', '  Acme  ')).toBe('Acme')
		expect(parse('text', '')).toBeNull()
	})

	test('Requirement: Edit like a spreadsheet — shown and exported by type', () => {
		expect(registry.currency.format(120000.5, { currency: '₹' })).toBe('₹1,20,000.50')
		expect(registry.percent.format(12, {})).toBe('12%')
		expect(registry.date.format('2019-03-12', {})).toBe('12/03/2019')
		expect(registry.yesNo.format(true, {})).toBe('Yes')
		expect(registry.multipleChoice.format(['A', 'B'], {})).toBe('A, B')
		expect(registry.percent.excel(12, {})).toEqual({ t: 'n', v: 0.12, z: '0.##%' })
		// D78: past Excel's 15 digits, a whole number is written as text so it stays exact.
		expect(registry.wholeNumber.excel(9007199254740991, {})).toEqual({ t: 's', v: '9007199254740991' })
		expect(registry.wholeNumber.excel(123456789012345, {})).toEqual({ t: 'n', v: 123456789012345, z: '0' })
		// D78: divided exactly, not in floating point.
		expect([0.000000001, 12.3456789012345, -7, 1e-20].map((n) => registry.percent.excel(n, {})?.v)).toEqual([1e-11, 0.123456789012345, -0.07, 1e-22])
		// Excel's own day number, so no time zone can shift the date.
		expect(registry.date.excel('2019-03-12', {})).toEqual({ t: 'n', v: 43536, z: 'dd-mmm-yyyy' })
		expect(registry.dateTime.excel('2019-03-12T14:30:00.000Z', {})).toEqual({ t: 'n', v: 43536 + 870 / 1440, z: 'dd-mmm-yyyy hh:mm' })
		// Every type is in the registry with the words people use.
		expect(fieldTypes.map((type) => registry[type].label)).toEqual([
			'Text',
			'Long text',
			'Number',
			'Whole number',
			'Currency',
			'Percent',
			'Yes/No',
			'Date',
			'Date & time',
			'Single choice',
			'Multiple choice',
			'Email',
			'Phone',
			'URL',
			'Link to another table',
			'Attachment'
		])
	})
})
