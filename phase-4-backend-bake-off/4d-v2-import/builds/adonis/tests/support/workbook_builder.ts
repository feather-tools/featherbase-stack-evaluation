/**
 * Builds spreadsheet files in code, for tests (tasks.md: "Test files are
 * generated in code by the tests themselves").
 *
 * A cell is given as a plain value, or as an explicit Excel cell: its type,
 * held value, number format and formula. Dates are given as `excelDate(...)`
 * so the held value is the serial number Excel stores.
 */
import * as XLSX from 'xlsx'

export type ExcelCell =
  | string
  | number
  | boolean
  | null
  | { t: 'n'; v: number; z?: string; f?: string }
  | { t: 's'; v: string }
  | { t: 'b'; v: boolean }
  | { t: 'e'; w: string }
  | { t: 'z'; f: string } // a formula saved without a value

export type SheetSpec = { name: string; rows: ExcelCell[][]; hidden?: boolean }

const ERROR_CODES: Record<string, number> = {
  '#NULL!': 0x00,
  '#DIV/0!': 0x07,
  '#VALUE!': 0x0f,
  '#REF!': 0x17,
  '#NAME?': 0x1d,
  '#NUM!': 0x24,
  '#N/A': 0x2a,
}

/** The serial number Excel holds for a date and time (1900 date system). */
export function excelDate(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0
): number {
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  return utc / 86_400_000 + 25569
}

function toSheetCell(cell: ExcelCell): XLSX.CellObject | undefined {
  if (cell === null) return undefined
  if (typeof cell === 'string') return { t: 's', v: cell }
  if (typeof cell === 'number') return { t: 'n', v: cell }
  if (typeof cell === 'boolean') return { t: 'b', v: cell }
  if (cell.t === 'e') return { t: 'e', v: ERROR_CODES[cell.w] ?? 0x2a, w: cell.w }
  if (cell.t === 'z') return { t: 'z', f: cell.f } as XLSX.CellObject
  return { ...cell } as XLSX.CellObject
}

function toWorkbook(sheets: SheetSpec[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new()
  for (const spec of sheets) {
    const ws: XLSX.WorkSheet = {}
    let maxCol = 0
    spec.rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        const sheetCell = toSheetCell(cell)
        if (sheetCell) ws[XLSX.utils.encode_cell({ r, c })] = sheetCell
        maxCol = Math.max(maxCol, c)
      })
    })
    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(spec.rows.length - 1, 0), c: maxCol },
    })
    XLSX.utils.book_append_sheet(wb, ws, spec.name)
  }
  wb.Workbook = { Sheets: sheets.map((s) => ({ name: s.name, Hidden: s.hidden ? 1 : 0 })) }
  return wb
}

/** An .xlsx (or .xls, BIFF8) file holding the given sheets. */
export function buildWorkbook(sheets: SheetSpec[], bookType: 'xlsx' | 'xls' = 'xlsx'): Buffer {
  return XLSX.write(toWorkbook(sheets), {
    type: 'buffer',
    bookType: bookType === 'xls' ? 'biff8' : 'xlsx',
    cellStyles: true,
    compression: true,
  }) as Buffer
}

/** A one-sheet .xlsx. */
export function buildSheet(rows: ExcelCell[][], name = 'Sheet1'): Buffer {
  return buildWorkbook([{ name, rows }])
}

/** A UTF-8 .csv with a byte-order mark, as Excel writes it. Every value is text. */
export function buildCsv(rows: (string | null)[][]): Buffer {
  const quote = (v: string | null) => {
    if (v === null) return ''
    return /[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v
  }
  const text = rows.map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n'
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])
}

/**
 * A workbook protected by a password: Excel saves it as a compound file
 * holding EncryptionInfo and EncryptedPackage streams instead of a zip.
 */
export function buildPasswordProtectedWorkbook(): Buffer {
  const cfb = XLSX.CFB.utils.cfb_new()
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptionInfo', Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]))
  XLSX.CFB.utils.cfb_add(cfb, '/EncryptedPackage', Buffer.alloc(64))
  return Buffer.from(XLSX.CFB.write(cfb, { type: 'buffer' }) as Buffer)
}
