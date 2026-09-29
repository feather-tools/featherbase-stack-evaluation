// The field-type registry (change 07): one entry per column type, used by the
// server (database type, constraints, validation, API document, filters) and
// the browser (parsing typed, pasted and imported values, display, export).
// The grid editors and form controls are keyed by the same names in
// src/web/tables/editors.tsx.

export const fieldTypes = [
	'text',
	'longText',
	'number',
	'wholeNumber',
	'currency',
	'percent',
	'yesNo',
	'date',
	'dateTime',
	'singleChoice',
	'multipleChoice',
	'email',
	'phone',
	'url',
	'link',
	'attachment'
] as const
export type FieldType = (typeof fieldTypes)[number]

export type ChoiceOption = { value: string; colour?: string }
export type ColumnSettings = {
	options?: ChoiceOption[]
	currency?: string
	// Link to another table: the target table's id.
	linkTableId?: number
}

// A stored value as the API carries it.
export type Value = string | number | boolean | string[] | null
export type Parsed = { ok: true; value: Value } | { ok: false; reason: string }

export type Operator =
	| 'is'
	| 'isNot'
	| 'contains'
	| 'notContains'
	| 'isEmpty'
	| 'isNotEmpty'
	| 'eq'
	| 'neq'
	| 'lt'
	| 'lte'
	| 'gt'
	| 'gte'
	| 'before'
	| 'after'
	| 'onOrBefore'
	| 'onOrAfter'
	| 'isAnyOf'
	| 'hasAnyOf'
	| 'hasAllOf'
	| 'isYes'
	| 'isNo'
	| 'hasFiles'
	| 'hasNoFiles'

export const operatorLabels: Record<Operator, string> = {
	is: 'is',
	isNot: 'is not',
	contains: 'contains',
	notContains: "doesn't contain",
	isEmpty: 'is empty',
	isNotEmpty: 'is not empty',
	eq: '=',
	neq: '≠',
	lt: '<',
	lte: '≤',
	gt: '>',
	gte: '≥',
	before: 'is before',
	after: 'is after',
	onOrBefore: 'is on or before',
	onOrAfter: 'is on or after',
	isAnyOf: 'is any of',
	hasAnyOf: 'has any of',
	hasAllOf: 'has all of',
	isYes: 'is yes',
	isNo: 'is no',
	hasFiles: 'has files',
	hasNoFiles: 'has no files'
}
// Operators that take no value.
export const unaryOperators: Operator[] = ['isEmpty', 'isNotEmpty', 'isYes', 'isNo', 'hasFiles', 'hasNoFiles']

// An .xlsx cell, as SheetJS writes it.
export type ExcelCell = { t: 'n' | 's' | 'b' | 'd'; v: number | string | boolean | Date; z?: string } | null

type Json = Record<string, unknown>

export type FieldTypeInfo = {
	label: string
	// Short description in the type picker.
	hint: string
	// The column's SQL type, and a CHECK on `col` (a quoted identifier), if any.
	sqlType: (settings: ColumnSettings) => string | null
	check?: (col: string, settings: ColumnSettings) => string | null
	// `timeZone`: where a date and time without one was written (default: where times are shown).
	parse: (raw: unknown, settings: ColumnSettings, context?: { timeZone?: string }) => Parsed
	// Shown in the grid and written to CSV.
	format: (value: Value, settings: ColumnSettings) => string
	// The exact value as plain text, for CSV: no symbol, grouping or % (D78). Defaults to `format`.
	csv?: (value: Value, settings: ColumnSettings) => string
	excel: (value: Value, settings: ColumnSettings) => ExcelCell
	jsonSchema: (settings: ColumnSettings) => Json
	operators: Operator[]
	// Numbers are right-aligned.
	numeric?: boolean
	// Attachment is kept outside the table and edited in the form only.
	formOnly?: boolean
}

// ── Parsing helpers ─────────────────────────────────────────────────────────

const empty = (raw: unknown) => raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')
const text = (raw: unknown) => (typeof raw === 'string' ? raw : String(raw)).trim()
const ok = (value: Value): Parsed => ({ ok: true, value })
const fail = (reason: string): Parsed => ({ ok: false, reason })

// "1,234.50", "1 234,5", "(12)", "-3", "₹ 1,20,000" → a canonical decimal string, or null.
export const parseDecimal = (raw: unknown, { symbols = [] as string[] } = {}): string | null => {
	// Excel keeps 15 significant digits; written out in full (no exponent).
	if (typeof raw === 'number') return Number.isFinite(raw) ? plainDigits.format(raw).replace(/^-0$/, '0') : null
	let s = text(raw)
	// Whole symbols only ("Rs." must not take a decimal point with it).
	for (const symbol of [...symbols].sort((a, b) => b.length - a.length)) s = s.split(symbol).join('')
	s = s.replace(/\s/g, '')
	let negative = false
	if (/^\(.*\)$/.test(s)) {
		negative = true
		s = s.slice(1, -1)
	}
	if (s.startsWith('-')) {
		negative = !negative
		s = s.slice(1)
	} else if (s.startsWith('+')) s = s.slice(1)
	if (!s) return null
	// An exponent ("1.5e3", "1e-400"), written out exactly.
	const exponent = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(s)
	if (exponent) {
		const power = Number(exponent[3])
		if (Math.abs(power) > 1000) return null
		const digits = exponent[1] + (exponent[2] ?? '')
		const point = exponent[1].length + power
		s = point <= 0 ? `0.${'0'.repeat(-point)}${digits}` : point >= digits.length ? digits + '0'.repeat(point - digits.length) : `${digits.slice(0, point)}.${digits.slice(point)}`
	}
	// A comma as the decimal separator when there's no dot and it isn't a thousands group ("1,5" or "12,75").
	if (!s.includes('.') && /^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.')
	// Thousands separators: Western (1,234,567) and Indian (12,34,567) groupings.
	if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replaceAll(',', '')
	if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null
	s = s.replace(/^0+(?=\d)/, '')
	if (s.startsWith('.')) s = `0${s}`
	return `${negative && !/^0(\.0*)?$/.test(s) ? '-' : ''}${s}`
}

const plainDigits = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 15 })

// Text that a number type would read differently: a phone's "+", digits in
// space-separated groups, a code's leading zeros. These don't fit a number.
const numberProblem = (raw: unknown, symbols: string[] = []): string | null => {
	if (typeof raw !== 'string') return null
	let s = raw
	for (const symbol of [...symbols].sort((a, b) => b.length - a.length)) s = s.split(symbol).join('')
	s = s.trim()
	if (s.startsWith('+')) return 'starts with + (use Phone for phone numbers)'
	if (/\d\s+\d/.test(s)) return 'has spaces between digits (use Phone or Text)'
	if (/^0\d/.test(s.replace(/^\(\s*|^-\s*/, ''))) return 'has leading zeros (use Text to keep them)'
	return null
}

// Significant digits of a canonical decimal string ("0.00120" has 2).
export const significantDigits = (decimal: string) => {
	const [whole, fraction = ''] = decimal.replace('-', '').split('.')
	const intDigits = whole.replace(/^0+/, '')
	const fracDigits = fraction.replace(/0+$/, '')
	return intDigits ? intDigits.length + fracDigits.length : fracDigits.replace(/^0+/, '').length
}
const MAX_DIGITS = 15
const tooPrecise = `has more than ${MAX_DIGITS} significant digits, so it can't be kept exactly`

// A percentage as Excel stores it (12 → 0.12), divided on the decimal text:
// in floating point 0.000000001 / 100 is 1.0000000000000001e-11 (D78).
const hundredth = (n: number) => {
	const decimal = plainDigits.format(n)
	const negative = decimal.startsWith('-')
	const [whole, fraction = ''] = decimal.replace('-', '').split('.')
	const padded = whole.padStart(3, '0')
	return Number(`${negative ? '-' : ''}${padded.slice(0, -2)}.${padded.slice(-2)}${fraction}`)
}

// A number column's value: refused when it would read differently or lose digits.
// `places`: the most decimal places the column holds (a currency's 2); more is refused, not rounded (D77).
const parseNumber = (raw: unknown, reason: string, { symbols = [] as string[], places }: { symbols?: string[]; places?: number } = {}): Parsed => {
	const problem = numberProblem(raw, symbols)
	if (problem) return fail(problem)
	let decimal = parseDecimal(raw, { symbols })
	if (decimal === null) return fail(reason)
	if (places !== undefined && (decimal.split('.')[1] ?? '').replace(/0+$/, '').length > places) return fail(`has more than ${places} decimal places`)
	const n = Number(decimal)
	if (!Number.isFinite(n)) return fail('is too large')
	// Below the smallest normal number, digits are lost; at zero, all of them.
	if (/[1-9]/.test(decimal) && Math.abs(n) < 2.2250738585072014e-308) return fail('is too small to keep exactly')
	if (significantDigits(decimal) > MAX_DIGITS) return fail(tooPrecise)
	return ok(Number(decimal))
}

const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const pad = (n: number) => String(n).padStart(2, '0')
const validDate = (y: number, m: number, d: number) => {
	if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) return false
	return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}
const isoDate = (y: number, m: number, d: number) => (validDate(y, m, d) ? `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}` : null)
const fullYear = (y: number) => (y < 100 ? (y < 70 ? 2000 + y : 1900 + y) : y)

// Day first (DD/MM/YYYY), as used in India, unless that can't be a date and month-first can.
export const parseDateText = (raw: string): string | null => {
	const s = raw.trim()
	let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s)
	if (m) return isoDate(+m[1], +m[2], +m[3])
	m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s)
	if (m) return isoDate(fullYear(+m[3]), +m[2], +m[1]) ?? isoDate(fullYear(+m[3]), +m[1], +m[2])
	m = /^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]+(\d{2}|\d{4})$/.exec(s)
	if (m) {
		const month = months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
		return month ? isoDate(fullYear(+m[3]), month, +m[1]) : null
	}
	m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s)
	if (m) {
		const month = months.indexOf(m[1].slice(0, 3).toLowerCase()) + 1
		return month ? isoDate(+m[3], month, +m[2]) : null
	}
	return null
}

const excelSerialDate = (n: number) => {
	// Excel day 25569 is 1970-01-01 (and 60 is the fictional 1900-02-29).
	if (!Number.isFinite(n) || n < 1 || n > 2958465) return null
	// To the nearest second, as the sheet shows it (Excel's fraction of a day isn't exact).
	return new Date(Math.round((n - 25569) * 86400) * 1000)
}

const hasTime = 'has a time of day (use Date & time)'
const parseDate = (raw: unknown): Parsed => {
	if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? fail('is not a date') : ok(raw.toISOString().slice(0, 10))
	if (typeof raw === 'number') {
		const date = excelSerialDate(raw)
		if (!date) return fail('is not a date')
		// A date holds no time of day; one would be lost (D77).
		return date.getTime() % 86400000 ? fail(hasTime) : ok(date.toISOString().slice(0, 10))
	}
	const s = text(raw)
	const day = parseDateText(s)
	if (day) return ok(day)
	const [, dayPart, time] = /^(\S+)[T\s](.*)$/.exec(s) ?? []
	const date = dayPart ? parseDateText(dayPart) : null
	if (!date) return fail('is not a date (use DD/MM/YYYY)')
	// Midnight is no time of day; any other would be lost.
	return /^0{1,2}:00(:00(\.0+)?)?(\s*am)?(Z|[+-]00:?00)?$/i.test(time.trim()) ? ok(date) : fail(hasTime)
}

// ── Date and time: a wall clock in a time zone ──────────────────────────────

// Where date-times are read and shown: the viewer's own zone in the browser
// (undefined: the runtime's); the server sets UTC and says so.
let displayZone: string | undefined
export const showTimesIn = (zone: string | undefined) => {
	displayZone = zone
}

type WallClock = { y: number; m: number; d: number; h: number; mi: number; s: number }
const wallClockIn = (instant: number, zone: string | undefined): WallClock => {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-GB', {
			timeZone: zone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(new Date(instant))
			.map(({ type, value }) => [type, value])
	)
	return { y: +parts.year, m: +parts.month, d: +parts.day, h: +parts.hour, mi: +parts.minute, s: +parts.second }
}
const utcOf = ({ y, m, d, h, mi, s }: WallClock) => {
	const date = new Date(Date.UTC(2000, m - 1, d, h, mi, s))
	date.setUTCFullYear(y)
	return date.getTime()
}
// The instant at which a clock in `zone` shows this date and time.
const instantIn = (wall: WallClock, zone: string | undefined) => {
	const target = utcOf(wall)
	let instant = target
	for (let i = 0; i < 3; i++) instant += target - utcOf(wallClockIn(instant, zone))
	return new Date(instant).toISOString()
}
export const validTimeZone = (zone: string) => {
	try {
		new Intl.DateTimeFormat('en', { timeZone: zone })
		return true
	} catch {
		return false
	}
}

// "YYYY-MM-DDTHH:mm" as the clock shows it where times are shown (for date-time inputs).
export const wallClockText = (iso: string) => {
	const { y, m, d, h, mi } = wallClockIn(Date.parse(iso), displayZone)
	return `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}T${pad(h)}:${pad(mi)}`
}

const parseDateTime = (raw: unknown, zone: string | undefined): Parsed => {
	if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? fail('is not a date and time') : ok(raw.toISOString())
	if (typeof raw === 'number') {
		// An Excel date-time is the clock as shown in the sheet.
		const date = excelSerialDate(raw)
		if (!date) return fail('is not a date and time')
		const d = date
		return ok(instantIn({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }, zone))
	}
	const s = text(raw)
	let m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s)
	if (m) {
		// Milliseconds are kept; anything finer can't be (D77).
		const fraction = (m[7] ?? '').slice(1).replace(/0+$/, '')
		if (fraction.length > 3) return fail('has more than millisecond precision')
		const ms = Number(fraction.padEnd(3, '0') || 0)
		if (!validDate(+m[1], +m[2], +m[3]) || +m[4] > 23 || +m[5] > 59 || +(m[6] ?? 0) > 59) return fail('is not a date and time')
		if (m[8]) {
			const date = new Date(s)
			return Number.isNaN(date.getTime()) ? fail('is not a date and time') : ok(date.toISOString())
		}
		const instant = instantIn({ y: +m[1], m: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +(m[6] ?? 0) }, zone)
		return ok(new Date(Date.parse(instant) + ms).toISOString())
	}
	m = /^(.+?)[\sT]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*([ap]m)?$/i.exec(s)
	const day = parseDateText(m ? m[1] : s)
	if (!day) return fail('is not a date and time (use DD/MM/YYYY HH:mm)')
	let hours = m ? +m[2] : 0
	if (m?.[6]) hours = (hours % 12) + (m[6].toLowerCase() === 'pm' ? 12 : 0)
	if (hours > 23 || (m && (+m[3] > 59 || +(m[4] ?? 0) > 59))) return fail('is not a time of day')
	const [y, mo, d] = day.split('-').map(Number)
	const instant = instantIn({ y, m: mo, d, h: hours, mi: m ? +m[3] : 0, s: m?.[4] ? +m[4] : 0 }, zone)
	return ok(new Date(Date.parse(instant) + Number((m?.[5] ?? '').padEnd(3, '0') || 0)).toISOString())
}

// Days since 1899-12-30, Excel's day 0, for a YYYY-MM-DD date.
const excelDay = (isoDay: string) => Math.round((Date.UTC(+isoDay.slice(0, 4), +isoDay.slice(5, 7) - 1, +isoDay.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000)

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const phonePattern = /^\+?[\d\s().-]+$/
const sqlString = (s: string) => `'${s.replaceAll("'", "''")}'`

const optionValues = (settings: ColumnSettings) => (settings.options ?? []).map(({ value }) => value)
const matchOption = (s: string, settings: ColumnSettings) =>
	optionValues(settings).find((option) => option.toLowerCase() === s.toLowerCase())

const textType = (label: string, hint: string, extra: Partial<FieldTypeInfo> = {}): FieldTypeInfo => ({
	label,
	hint,
	sqlType: () => 'text',
	parse: (raw) => (empty(raw) ? ok(null) : ok(text(raw))),
	format: (value) => (value === null ? '' : String(value)),
	excel: (value) => (value === null ? null : { t: 's', v: String(value) }),
	jsonSchema: () => ({ type: ['string', 'null'] }),
	operators: ['is', 'isNot', 'contains', 'notContains', 'isEmpty', 'isNotEmpty'],
	...extra
})

// Every digit that was kept (at most 15 significant), grouped the Indian way.
const numberFormatter = new Intl.NumberFormat('en-IN', { maximumSignificantDigits: 15 })
const wholeFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const moneyFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const currencySymbol = (settings: ColumnSettings) => settings.currency ?? '₹'
const numberOperators: Operator[] = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'isEmpty', 'isNotEmpty']
const dateOperators: Operator[] = ['is', 'before', 'after', 'onOrBefore', 'onOrAfter', 'isEmpty', 'isNotEmpty']

export const registry: Record<FieldType, FieldTypeInfo> = {
	text: textType('Text', 'A short line of text', {
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			const s = text(raw)
			return /[\r\n]/.test(s) ? fail('has a line break (use Long text)') : ok(s)
		}
	}),
	longText: textType('Long text', 'Several lines of text', {
		parse: (raw) => (empty(raw) ? ok(null) : ok(typeof raw === 'string' ? raw.replace(/\r\n?/g, '\n').trim() : String(raw))),
		operators: ['contains', 'notContains', 'isEmpty', 'isNotEmpty']
	}),
	number: {
		label: 'Number',
		hint: 'Any number, with decimals',
		sqlType: () => 'numeric',
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			return parseNumber(raw, 'is not a number')
		},
		format: (value) => (value === null ? '' : numberFormatter.format(Number(value))),
		csv: (value) => (value === null ? '' : plainDigits.format(Number(value))),
		excel: (value) => (value === null ? null : { t: 'n', v: Number(value) }),
		jsonSchema: () => ({ type: ['number', 'null'] }),
		operators: numberOperators,
		numeric: true
	},
	wholeNumber: {
		label: 'Whole number',
		hint: 'A number without decimals',
		sqlType: () => 'bigint',
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			const problem = numberProblem(raw)
			if (problem) return fail(problem)
			const decimal = parseDecimal(raw)
			if (decimal === null || !/^-?\d+$/.test(decimal)) return fail('is not a whole number')
			const n = Number(decimal)
			return Number.isSafeInteger(n) ? ok(n) : fail('is too large')
		},
		format: (value) => (value === null ? '' : wholeFormatter.format(Number(value))),
		csv: (value) => (value === null ? '' : String(value)),
		// Excel keeps 15 digits: a longer whole number is a text cell, so it stays exact (D78).
		excel: (value) =>
			value === null ? null : Math.abs(Number(value)) >= 1e15 ? { t: 's', v: String(value) } : { t: 'n', v: Number(value), z: '0' },
		jsonSchema: () => ({ type: ['integer', 'null'] }),
		operators: numberOperators,
		numeric: true
	},
	currency: {
		label: 'Currency',
		hint: 'Money, to two decimal places',
		sqlType: () => 'numeric(18,2)',
		parse: (raw, settings) => {
			if (empty(raw)) return ok(null)
			const parsed = parseNumber(raw, 'is not an amount', { symbols: ['₹', '$', '€', '£', 'Rs.', 'Rs', 'INR', currencySymbol(settings)], places: 2 })
			return parsed.ok && Math.abs(parsed.value as number) >= 1e16 ? fail('is too large') : parsed
		},
		format: (value, settings) => (value === null ? '' : `${currencySymbol(settings)}${moneyFormatter.format(Number(value))}`),
		csv: (value) => (value === null ? '' : plainDigits.format(Number(value))),
		excel: (value, settings) =>
			value === null ? null : { t: 'n', v: Number(value), z: `"${currencySymbol(settings)}"#,##0.00` },
		jsonSchema: () => ({ type: ['number', 'null'], description: 'Two decimal places' }),
		operators: numberOperators,
		numeric: true
	},
	percent: {
		label: 'Percent',
		hint: 'A percentage: 12 means 12%',
		sqlType: () => 'numeric',
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			return parseNumber(typeof raw === 'string' ? raw.replace(/%\s*$/, '') : raw, 'is not a percentage')
		},
		format: (value) => (value === null ? '' : `${numberFormatter.format(Number(value))}%`),
		// The percentage itself (12.345), not a fraction: it reads back as the same value.
		csv: (value) => (value === null ? '' : plainDigits.format(Number(value))),
		excel: (value) => (value === null ? null : { t: 'n', v: hundredth(Number(value)), z: '0.##%' }),
		jsonSchema: () => ({ type: ['number', 'null'], description: '12 means 12%' }),
		operators: numberOperators,
		numeric: true
	},
	yesNo: {
		label: 'Yes/No',
		hint: 'A tick: yes or no',
		sqlType: () => 'boolean',
		parse: (raw) => {
			if (typeof raw === 'boolean') return ok(raw)
			if (empty(raw)) return ok(null)
			const s = text(raw).toLowerCase()
			if (['yes', 'y', 'true', '1', '✓', '✔', 'x'].includes(s)) return ok(true)
			if (['no', 'n', 'false', '0'].includes(s)) return ok(false)
			return fail('is not yes or no')
		},
		format: (value) => (value === null ? '' : value ? 'Yes' : 'No'),
		excel: (value) => (value === null ? null : { t: 'b', v: Boolean(value) }),
		jsonSchema: () => ({ type: ['boolean', 'null'] }),
		operators: ['isYes', 'isNo']
	},
	date: {
		label: 'Date',
		hint: 'A calendar date',
		sqlType: () => 'date',
		parse: (raw) => (empty(raw) ? ok(null) : parseDate(raw)),
		format: (value) => {
			if (value === null) return ''
			const [y, m, d] = String(value).split('-')
			return `${d}/${m}/${y}`
		},
		// An Excel day number (days since 30 Dec 1899): a pure date, no time zone to shift it.
		excel: (value) => (value === null ? null : { t: 'n', v: excelDay(String(value)), z: 'dd-mmm-yyyy' }),
		jsonSchema: () => ({ type: ['string', 'null'], format: 'date' }),
		operators: dateOperators
	},
	dateTime: {
		label: 'Date & time',
		hint: 'A date with a time of day',
		sqlType: () => 'timestamptz',
		parse: (raw, _settings, context) => (empty(raw) ? ok(null) : parseDateTime(raw, context?.timeZone ?? displayZone)),
		// The clock where times are shown: the viewer's zone in the browser; "UTC" is said.
		// Seconds (and milliseconds) appear when there are any, so nothing is hidden.
		format: (value) => {
			if (value === null) return ''
			const instant = Date.parse(String(value))
			const { y, m, d, h, mi, s } = wallClockIn(instant, displayZone)
			const ms = ((instant % 1000) + 1000) % 1000
			const seconds = s || ms ? `:${pad(s)}${ms ? `.${String(ms).padStart(3, '0')}` : ''}` : ''
			return `${pad(d)}/${pad(m)}/${String(y).padStart(4, '0')} ${pad(h)}:${pad(mi)}${seconds}${displayZone === 'UTC' ? ' UTC' : ''}`
		},
		// Day number plus the time of day, to the second (the format shows minutes).
		excel: (value) => {
			if (value === null) return null
			const { y, m, d, h, mi, s } = wallClockIn(Date.parse(String(value)), displayZone)
			return { t: 'n', v: excelDay(`${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`) + (h * 3600 + mi * 60 + s) / 86400, z: 'dd-mmm-yyyy hh:mm' }
		},
		jsonSchema: () => ({ type: ['string', 'null'], format: 'date-time' }),
		operators: dateOperators
	},
	singleChoice: {
		label: 'Single choice',
		hint: 'One of a list of options',
		sqlType: () => 'text',
		check: (col, settings) => {
			const values = optionValues(settings)
			return values.length ? `${col} IN (${values.map(sqlString).join(', ')})` : `${col} IS NULL`
		},
		parse: (raw, settings) => {
			if (empty(raw)) return ok(null)
			const option = matchOption(text(raw), settings)
			return option === undefined ? fail('is not one of the options') : ok(option)
		},
		format: (value) => (value === null ? '' : String(value)),
		excel: (value) => (value === null ? null : { t: 's', v: String(value) }),
		jsonSchema: (settings) => ({ type: ['string', 'null'], enum: [...optionValues(settings), null] }),
		operators: ['is', 'isNot', 'isAnyOf', 'isEmpty', 'isNotEmpty']
	},
	multipleChoice: {
		label: 'Multiple choice',
		hint: 'Any number of options from a list',
		sqlType: () => 'text[]',
		check: (col, settings) => `${col} <@ ARRAY[${optionValues(settings).map(sqlString).join(', ')}]::text[]`,
		parse: (raw, settings) => {
			if (empty(raw) || (Array.isArray(raw) && raw.length === 0)) return ok(null)
			const parts = (Array.isArray(raw) ? raw.map(String) : text(raw).split(/[;,\n]/))
				.map((part) => part.trim())
				.filter(Boolean)
			const chosen: string[] = []
			for (const part of parts) {
				const option = matchOption(part, settings)
				if (option === undefined) return fail(`"${part}" is not one of the options`)
				if (!chosen.includes(option)) chosen.push(option)
			}
			return ok(chosen.length ? chosen : null)
		},
		format: (value) => (Array.isArray(value) ? value.join(', ') : ''),
		excel: (value) => (Array.isArray(value) && value.length ? { t: 's', v: value.join(', ') } : null),
		jsonSchema: (settings) => ({
			type: ['array', 'null'],
			items: { type: 'string', enum: optionValues(settings) },
			uniqueItems: true
		}),
		operators: ['hasAnyOf', 'hasAllOf', 'isEmpty', 'isNotEmpty']
	},
	email: textType('Email', 'An email address', {
		check: (col) => `${col} ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+$'`,
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			const s = text(raw).replace(/^mailto:/i, '')
			return emailPattern.test(s) ? ok(s) : fail('is not an email address')
		},
		jsonSchema: () => ({ type: ['string', 'null'], format: 'email' }),
		operators: ['is', 'contains', 'isEmpty', 'isNotEmpty']
	}),
	phone: textType('Phone', 'A phone number', {
		check: (col) => `${col} ~ '^\\+?[0-9 ().-]+$'`,
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			const s = text(raw)
			const digits = s.replace(/\D/g, '').length
			return phonePattern.test(s) && digits >= 5 && digits <= 20 ? ok(s) : fail('is not a phone number')
		},
		operators: ['is', 'contains', 'isEmpty', 'isNotEmpty']
	}),
	url: textType('URL', 'A web address', {
		check: (col) => `${col} ~ '^https?://[^[:space:]]+$'`,
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			let s = text(raw)
			if (!/^[a-z]+:\/\//i.test(s) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s)) s = `https://${s}`
			try {
				const url = new URL(s)
				return /^https?:$/.test(url.protocol) && !/\s/.test(s) ? ok(s) : fail('is not a web address')
			} catch {
				return fail('is not a web address')
			}
		},
		jsonSchema: () => ({ type: ['string', 'null'], format: 'uri' }),
		operators: ['is', 'contains', 'isEmpty', 'isNotEmpty']
	}),
	link: {
		label: 'Link to another table',
		hint: 'A record in another table',
		sqlType: () => 'bigint',
		// A title is matched to an id by the server (it knows the other table).
		parse: (raw) => {
			if (empty(raw)) return ok(null)
			const decimal = parseDecimal(raw)
			const n = decimal === null ? Number.NaN : Number(decimal)
			return Number.isSafeInteger(n) && n > 0 ? ok(n) : fail('is not a record in the linked table')
		},
		format: (value) => (value === null ? '' : `#${value}`),
		excel: (value) => (value === null ? null : { t: 'n', v: Number(value) }),
		jsonSchema: () => ({ type: ['integer', 'null'], minimum: 1, description: "The linked record's id" }),
		operators: ['is', 'isEmpty', 'isNotEmpty']
	},
	attachment: {
		label: 'Attachment',
		hint: 'Files, added in the form',
		sqlType: () => null,
		parse: () => fail('files are added in the form'),
		format: (value) => (value ? `${value} file${value === 1 ? '' : 's'}` : ''),
		excel: (value) => (value ? { t: 'n', v: Number(value) } : null),
		jsonSchema: () => ({ type: 'integer', readOnly: true, description: 'How many files; add them in the form' }),
		operators: ['hasFiles', 'hasNoFiles'],
		formOnly: true
	}
}

export const typeByLabel = (label: string) =>
	fieldTypes.find((type) => registry[type].label.toLowerCase() === label.trim().toLowerCase())

// ── Inference ───────────────────────────────────────────────────────────────

export type Inference = { type: FieldType; settings: ColumnSettings; misfits: number; total: number }

// Date & time before Date: the date parser also accepts (and drops) a time.
const candidates: FieldType[] = ['yesNo', 'wholeNumber', 'number', 'currency', 'percent', 'dateTime', 'date', 'email', 'url', 'phone']

// The narrowest type most values fit, with how many don't. Codes with leading
// zeros stay text; few distinct values in many rows become a single choice.
export const inferType = (raw: unknown[]): Inference => {
	const values = raw.filter((value) => !empty(value))
	const total = values.length
	if (!total) return { type: 'text', settings: {}, misfits: 0, total }
	const strings = values.map((value) => (value instanceof Date ? value.toISOString() : String(value).trim()))
	const leadingZeros = strings.some((s) => /^0\d/.test(s))
	const misfitsOf = (type: FieldType, settings: ColumnSettings = {}) =>
		values.filter((value) => !registry[type].parse(value, settings).ok).length
	// Enough fit: at least 90% of values, and never a guess from one value in a large column.
	const good = (misfits: number) => total - misfits >= Math.max(1, Math.ceil(total * 0.9))

	for (const type of candidates) {
		if (leadingZeros && ['wholeNumber', 'number', 'currency', 'percent'].includes(type)) continue
		// Numbers that are all 0/1 are counts, not yes/no.
		if (type === 'yesNo' && strings.every((s) => /^[01]$/.test(s))) continue
		if (type === 'currency' && !strings.some((s) => /[₹$€£]|Rs\.?|INR/.test(s))) continue
		if (type === 'percent' && !strings.some((s) => /%\s*$/.test(s))) continue
		if (type === 'phone' && !strings.some((s) => /^\+|\d[\s-]\d/.test(s))) continue
		if (type === 'dateTime' && !strings.some((s) => /\d:\d{2}/.test(s))) continue
		const misfits = misfitsOf(type)
		if (good(misfits)) return { type, settings: {}, misfits, total }
	}
	const distinct = [...new Set(strings)]
	if (total >= 20 && distinct.length <= 12 && distinct.length < total / 2 && !strings.some((s) => s.length > 40)) {
		return { type: 'singleChoice', settings: { options: distinct.sort().map((value) => ({ value })) }, misfits: 0, total }
	}
	if (strings.some((s) => /\n/.test(s) || s.length >= 250)) return { type: 'longText', settings: {}, misfits: 0, total }
	return { type: 'text', settings: {}, misfits: 0, total }
}

// Choice colours offered in the designer (pill backgrounds with readable text).
export const choiceColours = ['sky', 'green', 'amber', 'rose', 'violet', 'teal', 'orange', 'slate'] as const

// ── The shape a value arrives in ────────────────────────────────────────────

// Each type holds one kind of JSON value. Anything else (an object, a list, a
// list inside Multiple choice's list) is refused before parsing, so nothing is
// turned into text or flattened on the way in. Text has a length limit too.
const shapeOf = (raw: unknown) =>
	Array.isArray(raw) ? 'a list' : raw !== null && typeof raw === 'object' && !(raw instanceof Date) ? 'an object' : null
const nounOf: Record<FieldType, string> = {
	text: 'text',
	longText: 'text',
	number: 'a number',
	wholeNumber: 'a whole number',
	currency: 'an amount',
	percent: 'a percentage',
	yesNo: 'yes or no',
	date: 'a date',
	dateTime: 'a date and time',
	singleChoice: 'one option',
	multipleChoice: 'options',
	email: 'an email address',
	phone: 'a phone number',
	url: 'a web address',
	link: 'a record',
	attachment: 'a file'
}
// The most rows one import takes (one transaction; about 15 MB of JSON).
export const MAX_IMPORT_ROWS = 50_000

const characters = (text: string) => {
	let count = 0
	for (const _ of text) count++
	return count
}
export const maxLength = (type: FieldType) => (type === 'longText' ? 1_000_000 : 10_000)
for (const type of fieldTypes) {
	const parseValue = registry[type].parse
	registry[type].parse = (raw, settings, context) => {
		if (type === 'multipleChoice' && Array.isArray(raw)) {
			if (raw.some((item) => shapeOf(item))) return fail('has a list inside the list')
			return parseValue(raw, settings, context)
		}
		const shape = shapeOf(raw)
		if (shape) return fail(`is ${shape}, not ${nounOf[type]}`)
		// Characters, not UTF-16 units: an emoji is one. (Only counted when it could matter.)
		if (typeof raw === 'string' && raw.length > maxLength(type) && characters(raw) > maxLength(type))
			return fail(`is too long (at most ${maxLength(type).toLocaleString('en-US')} characters)`)
		return parseValue(raw, settings, context)
	}
}
