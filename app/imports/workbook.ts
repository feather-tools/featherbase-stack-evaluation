/**
 * Workbook: parse an uploaded file into sheets of cells (design.md §2.2).
 * Hides SheetJS, format sniffing, sheet visibility, the BOM and sparse rows.
 */
import * as XLSX from 'xlsx'
import type { SourceCell } from '#shared/types'
import { NotASpreadsheet, OldExcelFormat, PasswordProtected } from './exceptions.js'

export type SheetRow = { rowNumber: number; cells: SourceCell[] }
/** A sheet as the chooser shows it; `summary` is "6 rows", "no header row" or "empty". */
export type SheetInfo = { name: string; hidden: boolean; dataRows: number; summary: string }

export type Workbook = {
  format: 'xlsx' | 'xls' | 'csv'
  sheets: SheetInfo[]
  /** Q4: the first visible sheet with a header of at least two filled cells and a row below it. */
  defaultSheet: string
  /** Every row from row 1 to the last filled row, empty rows included. */
  rows(sheet: string): SheetRow[]
}

const ZIP = [0x50, 0x4b]
const COMPOUND_FILE = [0xd0, 0xcf, 0x11, 0xe0]

function startsWith(bytes: Buffer, signature: number[]): boolean {
  return signature.every((b, i) => bytes[i] === b)
}

function sniff(bytes: Buffer, fileName: string, readXls: boolean): 'xlsx' | 'xls' | 'csv' {
  if (startsWith(bytes, ZIP)) return 'xlsx'
  if (startsWith(bytes, COMPOUND_FILE)) return 'xls'
  if (fileName.toLowerCase().endsWith('.csv')) return 'csv'
  throw new NotASpreadsheet(readXls)
}

function toSourceCell(cell: XLSX.CellObject | undefined, date1904: boolean): SourceCell {
  if (!cell) return { kind: 'blank' }
  switch (cell.t) {
    case 'n': {
      const number: SourceCell = {
        kind: 'number',
        value: cell.v as number,
        format: String(cell.z ?? 'General'),
        shown: cell.w ?? String(cell.v),
      }
      return date1904 ? { ...number, date1904: true } : number
    }
    case 's':
      return { kind: 'text', text: String(cell.v ?? '') }
    case 'b':
      return { kind: 'boolean', value: Boolean(cell.v) }
    case 'e':
      return { kind: 'error', shown: cell.w ?? '#ERROR' }
    case 'd':
      // Not produced: files are read without cellDates.
      return { kind: 'text', text: String(cell.w ?? cell.v) }
    case 'z':
      return cell.f ? { kind: 'no-saved-value' } : { kind: 'blank' }
    default:
      return { kind: 'blank' }
  }
}

function filled(cell: SourceCell): boolean {
  return cell.kind !== 'blank' && !(cell.kind === 'text' && cell.text.trim() === '')
}

function readRows(sheet: XLSX.WorkSheet, date1904: boolean): SheetRow[] {
  const dense = (sheet['!data'] ?? []) as (XLSX.CellObject[] | undefined)[]
  const rows: SheetRow[] = []
  let last = -1
  dense.forEach((row, r) => {
    if (row?.some((c) => c && filled(toSourceCell(c, date1904)))) last = r
  })
  for (let r = 0; r <= last; r++) {
    const row = dense[r] ?? []
    const cells: SourceCell[] = []
    for (let c = 0; c < row.length; c++) cells[c] = toSourceCell(row[c], date1904)
    for (let c = 0; c < cells.length; c++) cells[c] ??= { kind: 'blank' }
    rows.push({ rowNumber: r + 1, cells })
  }
  return rows
}

export function filledCount(row: SheetRow): number {
  return row.cells.filter(filled).length
}

function parse(bytes: Buffer, format: 'xlsx' | 'xls' | 'csv', readXls = true): XLSX.WorkBook {
  const options = { dense: true, cellNF: true, cellFormula: true, sheetStubs: true } as const
  if (format === 'csv') {
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new NotASpreadsheet(readXls)
    }
    if (text.includes('�')) throw new NotASpreadsheet(readXls)
    return XLSX.read(text, { ...options, type: 'string', raw: true })
  }
  try {
    return XLSX.read(bytes, { ...options, type: 'buffer' })
  } catch (error) {
    if (error instanceof Error && /password/i.test(error.message)) throw new PasswordProtected()
    throw new NotASpreadsheet(readXls)
  }
}

export function openWorkbook(
  bytes: Buffer,
  fileName: string,
  options: { readXls?: boolean } = {}
): Workbook {
  const readXls = options.readXls ?? true
  const format = sniff(bytes, fileName, readXls)
  // A compound file is an .xls, or a password-protected workbook: parsing tells which.
  const book = parse(bytes, format, readXls)
  if (format === 'xls' && !readXls) throw new OldExcelFormat(fileName)
  const date1904 = Boolean(book.Workbook?.WBProps?.date1904)
  const visibility = book.Workbook?.Sheets ?? []
  const cache = new Map<string, SheetRow[]>()
  const rows = (name: string) => {
    let r = cache.get(name)
    if (!r) {
      const sheet = book.Sheets[name]
      if (!sheet) throw new Error(`No sheet named ${name}`)
      r = readRows(sheet, date1904)
      cache.set(name, r)
    }
    return r
  }
  const sheets: SheetInfo[] = book.SheetNames.map((name, i) => {
    const all = rows(name)
    const header = all.findIndex((row) => filledCount(row) >= 2)
    const dataRows =
      header === -1 ? 0 : all.slice(header + 1).filter((r) => filledCount(r) > 0).length
    const summary =
      dataRows > 0
        ? `${dataRows.toLocaleString('en-US')} ${dataRows === 1 ? 'row' : 'rows'}`
        : all.some((r) => filledCount(r) > 0)
          ? 'no header row'
          : 'empty'
    return { name, hidden: Boolean(visibility[i]?.Hidden), dataRows, summary }
  })
  const visible = sheets.filter((s) => !s.hidden)
  const withTable = visible.find((s) => s.dataRows > 0)
  const withAnything = visible.find((s) => rows(s.name).length > 0)
  const defaultSheet = (withTable ?? withAnything ?? visible[0] ?? sheets[0])?.name
  if (!defaultSheet) throw new NotASpreadsheet(readXls)
  return { format, sheets, defaultSheet, rows }
}
