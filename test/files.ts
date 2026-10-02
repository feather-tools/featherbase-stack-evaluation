// Test files are generated in code by the tests themselves (tasks.md).
import { writeWorkbook, type WriteCell, type WriteSheet } from '../src/server/spreadsheet'

export const xlsx = (rows: WriteCell[][], name = 'Sheet1') => writeWorkbook([{ name, rows }], 'xlsx')
export const workbook = (sheets: WriteSheet[], type: 'xlsx' | 'xls' = 'xlsx') => writeWorkbook(sheets, type)

/** An Excel date cell for a wall-clock time, with a display format. */
export function excelDate(y: number, m: number, d: number, h = 0, mi = 0, s = 0, ms = 0, z = h || mi || s || ms ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy') {
  const serial = (Date.UTC(y, m - 1, d, h, mi, s, ms) - Date.UTC(1899, 11, 30)) / 86_400_000
  return { v: serial, z }
}

const NAMES = ['Acme Traders', 'Bharat Metals', 'Kovai Tools', 'Delta Supplies', 'Eastern Wire', 'Fine Fasteners', 'Gupta & Sons', 'Hind Bearings']

/** The clean 40-row supplier list of slice 1's "Try it": Name, Code, Rating, Active, Since. */
export function suppliers(n = 40): WriteCell[][] {
  const rows: WriteCell[][] = [['Name', 'Code', 'Rating', 'Active', 'Since']]
  for (let i = 1; i <= n; i++)
    rows.push([
      `${NAMES[(i - 1) % NAMES.length]} ${i}`,
      `SUP-${String(i).padStart(3, '0')}`,
      (i % 5) + 1,
      i % 3 === 0 ? 'No' : 'Yes',
      excelDate(2018 + (i % 7), (i % 12) + 1, (i % 27) + 1),
    ])
  return rows
}
