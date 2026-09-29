import type * as XLSXTypes from 'xlsx'

// SheetJS is large: it loads the first time a file is read or written.
const sheetjs = () => import('xlsx')
import { type FieldType, registry, type Value } from '../../shared/field-types'

// Reading and writing .xlsx, .xls and .csv in the browser with SheetJS (change 07).

export type Sheet = { name: string; hidden: boolean; rows: (string | number | boolean | null)[][] }

// Every sheet of a workbook, as rows of plain cell values. A date cell becomes
// the clock Excel shows, without a zone ("2026-03-15", or "2026-03-15T16:00:00"
// with a time): SheetJS gives it as a local Date, and turning that into a UTC
// instant would move a date to the day before east of Greenwich.
export const readWorkbook = async (file: File): Promise<Sheet[]> => {
	const XLSX = await sheetjs()
	const data = await file.arrayBuffer()
	const workbook = XLSX.read(data, { type: 'array', cellDates: true, dense: true, codepage: 65001 })
	return workbook.SheetNames.map((name, index) => {
		const sheet = workbook.Sheets[name]
		const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true })
		const rows = raw.map((row) =>
			row.map((cell) => {
				if (cell instanceof Date) {
					// Excel's fraction of a day isn't exact in binary: 09:15 can come back as
					// 09:14:59.999. The nearest second is what the sheet shows.
					const shown = new Date(Math.round(cell.getTime() / 1000) * 1000)
					const pad = (n: number) => String(n).padStart(2, '0')
					const day = `${String(shown.getFullYear()).padStart(4, '0')}-${pad(shown.getMonth() + 1)}-${pad(shown.getDate())}`
					const time = `${pad(shown.getHours())}:${pad(shown.getMinutes())}:${pad(shown.getSeconds())}`
					return time === '00:00:00' ? day : `${day}T${time}`
				}
				if (cell === null || cell === undefined) return null
				// A number as Excel keeps it: 15 significant digits (0.1 + 0.2 is 0.3).
				if (typeof cell === 'number') return Number.isFinite(cell) ? Number(cell.toPrecision(15)) : String(cell)
				return typeof cell === 'boolean' ? cell : String(cell)
			})
		)
		// Drop trailing empty rows.
		while (rows.length && rows.at(-1)!.every((cell) => cell === null || cell === '')) rows.pop()
		const hidden = Boolean(workbook.Workbook?.Sheets?.[index]?.Hidden)
		return { name, hidden, rows }
	})
}

// The header: the first row, within the first ten, whose cells are mostly filled
// with text and which has data under it (title rows and blank rows are skipped).
export const guessHeaderRow = (rows: Sheet['rows']) => {
	const width = Math.max(0, ...rows.slice(0, 30).map((row) => row.filter((cell) => cell !== null && cell !== '').length))
	for (let index = 0; index < Math.min(10, rows.length); index++) {
		const filled = rows[index].filter((cell) => cell !== null && cell !== '')
		if (filled.length >= Math.max(1, Math.ceil(width * 0.6)) && filled.every((cell) => typeof cell === 'string')) return index
	}
	return 0
}

// Column headings from the header row: blank ones get "Column N", repeats get a number.
export const headings = (row: Sheet['rows'][number], count: number) => {
	const seen = new Map<string, number>()
	return Array.from({ length: count }, (_, index) => {
		let name = String(row?.[index] ?? '').trim() || `Column ${index + 1}`
		const key = name.toLowerCase()
		const times = (seen.get(key) ?? 0) + 1
		seen.set(key, times)
		if (times > 1) name = `${name} ${times}`
		return name
	})
}

type Column = { name: string; type: FieldType; settings: Parameters<(typeof registry)[FieldType]['format']>[1] }

// A row to export: values, the link titles, and values kept as typed (flagged) by column.
type Row = { values: Value[]; links?: (string | undefined)[]; flags?: (string | undefined)[] }

// A workbook of rows with each value formatted by its type, as SheetJS cells.
// A flagged value is written exactly as it was typed, as text.
export const workbookOf = async (sheetName: string, columns: Column[], rows: Row[], extra?: string[]) => {
	const XLSX = await sheetjs()
	const sheet: XLSXTypes.WorkSheet = {}
	const header = [...columns.map(({ name }) => name), ...(extra ?? [])]
	header.forEach((name, col) => (sheet[XLSX.utils.encode_cell({ r: 0, c: col })] = { t: 's', v: name }))
	rows.forEach(({ values, links, flags }, index) => {
		values.forEach((value, col) => {
			const column = columns[col]
			let cell: XLSXTypes.CellObject | null
			if (flags?.[col] !== undefined) cell = { t: 's', v: flags[col]! }
			else if (!column) cell = value === null || value === undefined ? null : { t: 's', v: String(value) }
			else if (column.type === 'link' && links?.[col]) cell = { t: 's', v: links[col]! }
			else cell = registry[column.type].excel(value, column.settings) as XLSXTypes.CellObject | null
			if (cell) sheet[XLSX.utils.encode_cell({ r: index + 1, c: col })] = cell
		})
	})
	sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: Math.max(header.length - 1, 0) } })
	sheet['!cols'] = header.map((name) => ({ wch: Math.min(40, Math.max(10, name.length + 2)) }))
	const workbook = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '))
	return workbook
}

// CSV with each value formatted as the grid shows it (a flagged value as typed).
export const csvOf = (columns: Column[], rows: Row[]) => {
	const quote = (text: string) => (/[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
	const lines = [columns.map(({ name }) => quote(name)).join(',')]
	for (const { values, links, flags } of rows)
		lines.push(
			values
				.map((value, col) => {
					const column = columns[col]
					if (flags?.[col] !== undefined) return quote(flags[col]!)
					if (column.type === 'link' && links?.[col]) return quote(links[col]!)
					return quote(value === null || value === undefined ? '' : registry[column.type].format(value, column.settings))
				})
				.join(',')
		)
	return `${lines.join('\r\n')}\r\n`
}

export const download = (name: string, data: Blob) => {
	const url = URL.createObjectURL(data)
	const link = document.createElement('a')
	link.href = url
	link.download = name
	document.body.append(link)
	link.click()
	link.remove()
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadWorkbook = async (name: string, workbook: XLSXTypes.WorkBook | Promise<XLSXTypes.WorkBook>) => {
	const XLSX = await sheetjs()
	const bytes = XLSX.write(await workbook, { bookType: 'xlsx', type: 'array', cellDates: true })
	download(name, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
}

// Rows that failed an import, with their spreadsheet row number and the reason.
export const failedRowsWorkbook = async (header: string[], failed: { row: number; reason: string; cells: Sheet['rows'][number] }[]) => {
	const XLSX = await sheetjs()
	const sheet = XLSX.utils.aoa_to_sheet([['Row', ...header, 'Reason'], ...failed.map(({ row, reason, cells }) => [row, ...cells, reason])])
	const workbook = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(workbook, sheet, 'Failed rows')
	return workbook
}
