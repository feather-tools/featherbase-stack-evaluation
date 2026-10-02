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

/** Slice 2's "Try it": 12.5% cells, ₹ amounts, text dates, "chennai", "acme.in" and "044-2345 6789". */
export function everyType(): WriteCell[][] {
  const rows: WriteCell[][] = [['Supplier', 'Discount', 'Amount', 'Since', 'City', 'Website', 'Phone']]
  for (let i = 1; i <= 20; i++)
    rows.push([
      `Supplier ${i}`,
      { v: [0.125, 0.08, 0.1][i % 3], z: '0.0%' },
      { v: 1000 + i * 12.5, z: '"₹"#,##0.00' },
      i === 1 ? '25/12/2020' : `${String((i % 12) + 1).padStart(2, '0')}/0${(i % 9) + 1}/2021`,
      i % 7 === 3 ? 'chennai' : ['Chennai', 'Mumbai', 'Pune'][i % 3],
      i % 2 ? 'acme.in' : 'https://kovai.in',
      i % 2 ? '044-2345 6789' : '+91 98000 40001',
    ])
  return rows
}

/** Slice 3's "Try it": a title row, a hidden sheet, and SUP-007 at spreadsheet rows 8 and 20. */
export function messySuppliers(): WriteSheet[] {
  const rows: WriteCell[][] = [['Supplier list 2026'], [], ['Supplier name', 'Code', 'City']]
  for (let i = 1; i <= 30; i++) rows.push([`Supplier ${i}`, `SUP-${String(i + 100).padStart(3, '0')}`, ['Chennai', 'Mumbai', 'Pune'][i % 3]])
  rows[7][1] = 'SUP-007'
  rows[19][1] = 'SUP-007'
  return [
    { name: 'Suppliers', rows },
    { name: 'Archive', rows: [['Old name', 'Old code'], ['Gone Traders', 'X-1']], hidden: true },
  ]
}

/** Slice 4's "Try it": n/a ratings, a blank name, decimals in Quantity and one long note. */
export function suppliersToFix(): WriteCell[][] {
  const rows: WriteCell[][] = [['Supplier name', 'Rating', 'Quantity', 'Notes']]
  for (let i = 1; i <= 20; i++) rows.push([`Supplier ${i}`, (i % 5) + 1, i * 10, `note ${i}`])
  rows[4][1] = 'n/a'
  rows[9][1] = 'n/a'
  rows[6][0] = null
  rows[2][2] = 3.5
  rows[3][2] = 2.5
  rows[12][3] = 'x'.repeat(300)
  return rows
}

/** Slice 5's "Try it": new prices for P-101 … P-110, with P-104's Discount left blank. */
export function priceList(): WriteCell[][] {
  return [['Code', 'Price', 'Discount'], ...Array.from({ length: 10 }, (_, i) => [`P-${101 + i}`, 200 + i * 10, i === 3 ? null : (i % 4) * 5])]
}

/** New products, one of them in Pune, which isn't one of City's options. */
export function newProducts(): WriteCell[][] {
  return [['Code', 'Name', 'Price', 'City'], ['P-201', 'Pulley', 75, 'Chennai'], ['P-202', 'Shaft', 120, 'Pune'], ['P-203', 'Gear', 90, 'pune']]
}
