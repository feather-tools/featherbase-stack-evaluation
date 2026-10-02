/**
 * "Products" for tests of imports into an existing table.
 */
import { makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

/** "Products" (Code key, Price ₹) with `count` products at ₹100, and a price list setting each to ₹150. */
export async function productsAndPrices(count: number) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  const { table } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [
      { name: 'Code', key: true },
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
    ],
    Array.from({ length: count }, (_, i) => ({ Code: `P-${1001 + i}`, Price: '100.00' }))
  )
  const rows: ExcelCell[][] = [['Code', 'Price']]
  for (let i = 0; i < count; i++) rows.push([`P-${1001 + i}`, 150])
  return { siraj, purchasing, table, file: buildSheet(rows) }
}
