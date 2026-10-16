/**
 * The supplier list the import scenarios share, as rows of cells.
 */
import type { ExcelCell } from './workbook_builder.js'

export const SUPPLIER_HEADER = ['Supplier name', 'Code', 'City', 'Rating']

export function supplierList(count = 10): ExcelCell[][] {
  const cities = ['Chennai', 'Mumbai', 'Pune']
  return [
    SUPPLIER_HEADER,
    ...Array.from({ length: count }, (_, i) => [
      `Supplier ${i + 1}`,
      i === 0 ? '00042' : `SUP-${String(i + 1).padStart(3, '0')}`,
      cities[i % 3],
      (i % 5) + 1,
    ]),
  ]
}

/** The same list as CSV text cells. */
export function supplierListAsText(count = 10): string[][] {
  return supplierList(count).map((row) => row.map((cell) => String(cell)))
}
