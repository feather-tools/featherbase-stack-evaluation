// File bytes -> sheets of source cells. The only module that knows SheetJS or Excel's
// file formats, number formats and date systems (design.md §2.1).
import * as XLSX from 'xlsx'
import { classifyFormat, type FormatInfo } from './formats'

export type { FormatInfo } from './formats'

export type SourceCell =
  | { kind: 'blank' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number; format: FormatInfo; shown: string }
  /** an Excel date cell: the wall-clock time it holds, rounded to the millisecond, no zone */
  | { kind: 'date'; wallClock: string; hasTime: boolean; format: FormatInfo; shown: string }
  | { kind: 'boolean'; value: boolean; shown: string }
  | { kind: 'error'; shown: string }
  | { kind: 'no-saved-value' }

export type SheetInfo = { name: string; hidden: boolean; filledRows: number }

export interface Workbook {
  kind: 'xlsx' | 'xls' | 'csv'
  sheets: SheetInfo[]
  /** Row-major; [0] is spreadsheet row 1. Rows run to the last filled row. */
  read(sheet: string): SourceCell[][]
}

export class FileRefused extends Error {
  constructor(public reason: 'not-a-spreadsheet' | 'password-protected') {
    super(reason)
  }
}

const BLANK: SourceCell = { kind: 'blank' }

export function openWorkbook(file: { name: string; bytes: Uint8Array }): Workbook {
  const kind = sniff(file)
  if (kind === 'csv') return openCsv(file.bytes)
  let wb: XLSX.WorkBook
  try {
    // sheetStubs: a formula saved without its value (<f>…</f><v/>, as openpyxl writes it) is kept as a stub with its formula
    wb = XLSX.read(file.bytes, { type: 'array', cellNF: true, cellText: true, cellFormula: true, cellDates: false, dense: true, sheetStubs: true })
  } catch (e) {
    if (/password/i.test((e as Error).message)) throw new FileRefused('password-protected')
    throw new FileRefused('not-a-spreadsheet')
  }
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904)
  const cache = new Map<string, SourceCell[][]>()
  const grid = (name: string) => {
    let g = cache.get(name)
    if (!g) cache.set(name, (g = readSheet(wb.Sheets[name], date1904)))
    return g
  }
  return {
    kind,
    sheets: wb.SheetNames.map((name, i) => ({
      name,
      hidden: Boolean(wb.Workbook?.Sheets?.[i]?.Hidden),
      filledRows: grid(name).filter((r) => r.some((c) => c.kind !== 'blank')).length,
    })),
    read: (name) => {
      if (!wb.Sheets[name]) throw new Error(`No sheet ${name}`)
      return grid(name)
    },
  }
}

function sniff(file: { name: string; bytes: Uint8Array }): 'xlsx' | 'xls' | 'csv' {
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  const b = file.bytes
  const zip = b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04
  const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0
  if (ext === 'xlsx' || ext === 'xlsm') {
    if (zip || ole) return 'xlsx' // an encrypted .xlsx is an OLE container
  } else if (ext === 'xls') {
    if (ole || zip) return 'xls'
  } else if (ext === 'csv') {
    if (isText(b)) return 'csv'
  }
  throw new FileRefused('not-a-spreadsheet')
}

function isText(b: Uint8Array): boolean {
  const head = b.subarray(0, 64 * 1024)
  if (head.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b)
    return true
  } catch {
    return false
  }
}

function openCsv(bytes: Uint8Array): Workbook {
  const text = new TextDecoder('utf-8').decode(bytes).replace(/^\ufeff/, '')
  const wb = XLSX.read(text, { type: 'string', raw: true, dense: true })
  const name = wb.SheetNames[0]
  const ws = wb.Sheets[name]
  const rows: SourceCell[][] = []
  const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null
  if (range) {
    for (let r = 0; r <= range.e.r; r++) {
      const row: SourceCell[] = []
      for (let c = 0; c <= range.e.c; c++) {
        const cell = ws['!data']?.[r]?.[c]
        const v = cell?.v == null ? '' : String(cell.v)
        row.push(v === '' ? BLANK : { kind: 'text', text: lineEndings(v) })
      }
      rows.push(row)
    }
  }
  trimTrailingEmpty(rows)
  return {
    kind: 'csv',
    sheets: [{ name, hidden: false, filledRows: rows.filter((r) => r.some((c) => c.kind !== 'blank')).length }],
    read: () => rows,
  }
}

function readSheet(ws: XLSX.WorkSheet | undefined, date1904: boolean): SourceCell[][] {
  if (!ws || !ws['!ref']) return []
  const range = XLSX.utils.decode_range(ws['!ref'])
  const data = ws['!data'] ?? []
  const rows: SourceCell[][] = []
  for (let r = 0; r <= range.e.r; r++) {
    const row: SourceCell[] = []
    for (let c = 0; c <= range.e.c; c++) row.push(toSourceCell(data[r]?.[c], date1904))
    rows.push(row)
  }
  trimTrailingEmpty(rows)
  return rows
}

function trimTrailingEmpty(rows: SourceCell[][]) {
  while (rows.length && rows[rows.length - 1].every((c) => c.kind === 'blank')) rows.pop()
}

function toSourceCell(cell: XLSX.CellObject | undefined, date1904: boolean): SourceCell {
  if (!cell) return BLANK
  // a formula with no saved value: SheetJS's own writer gives no v; openpyxl's <v/> arrives as a stub (t 'z')
  if (cell.f !== undefined && (cell.v === undefined || cell.t === 'z')) return { kind: 'no-saved-value' }
  switch (cell.t) {
    case 'z':
      return BLANK
    case 's': {
      const text = lineEndings(String(cell.v ?? ''))
      return text === '' ? BLANK : { kind: 'text', text }
    }
    case 'b':
      return { kind: 'boolean', value: Boolean(cell.v), shown: cell.w ?? (cell.v ? 'TRUE' : 'FALSE') }
    case 'e':
      return { kind: 'error', shown: cell.w ?? '#ERROR' }
    case 'n': {
      const value = cell.v as number
      const format = classifyFormat(String(cell.z ?? 'General'))
      const shown = cell.w ?? String(value)
      if (format.kind === 'date' || format.kind === 'datetime') {
        const { wallClock, fraction } = serialToWallClock(value, date1904)
        return { kind: 'date', wallClock, hasTime: format.kind === 'datetime' || fraction, format, shown }
      }
      return { kind: 'number', value, format, shown }
    }
    case 'd': // only with cellDates; kept for completeness
      return { kind: 'text', text: cell.w ?? String(cell.v) }
    default:
      return BLANK
  }
}

const DAY_MS = 86_400_000

/** Excel serial -> wall-clock time to the millisecond, rounding float noise as Excel does. */
export function serialToWallClock(serial: number, date1904 = false): { wallClock: string; fraction: boolean } {
  const ms = Math.round(serial * DAY_MS)
  let epoch: number
  if (date1904) epoch = Date.UTC(1904, 0, 1)
  else epoch = serial < 61 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30) // Excel's fictional 29 Feb 1900
  const wallClock = new Date(epoch + ms).toISOString().slice(0, 23)
  return { wallClock, fraction: ms % DAY_MS !== 0 }
}

function lineEndings(s: string): string {
  return s.replace(/\r\n?/g, '\n') // D80
}

/** Write helpers for tests and the Rows to fix export live in ./write. */
export { writeWorkbook, type WriteCell, type WriteSheet } from './write'
