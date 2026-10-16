import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { mkdir, writeFile } from 'node:fs/promises'
import {
  buildSheet,
  buildWorkbook,
  excelDate,
  type ExcelCell,
} from '#tests/support/workbook_builder'

/**
 * Writes the spreadsheets each slice's "Try it" uses into tmp/try-it/.
 */
export default class TryItFiles extends BaseCommand {
  static commandName = 'try-it:files'
  static description = 'Write the spreadsheets used by the "Try it" steps into tmp/try-it/'
  static options: CommandOptions = { startApp: false }

  async run() {
    const dir = new URL('../tmp/try-it/', import.meta.url)
    await mkdir(dir, { recursive: true })

    const cities = ['Chennai', 'Mumbai', 'Pune', 'Delhi', 'Kochi', 'Madurai']
    const suppliers: ExcelCell[][] = [['Name', 'Code', 'Rating', 'Active', 'Since']]
    for (let i = 1; i <= 40; i++) {
      suppliers.push([
        `${cities[i % cities.length]} Supplier ${i}`,
        `SUP-${String(i).padStart(3, '0')}`,
        (i % 5) + 1,
        i % 4 === 0 ? 'No' : 'Yes',
        { t: 'n', v: excelDate(2015 + (i % 10), (i % 12) + 1, (i % 28) + 1), z: 'dd/mm/yyyy' },
      ])
    }
    await writeFile(new URL('suppliers.xlsx', dir), buildSheet(suppliers, 'Suppliers'))
    this.logger.success('Wrote tmp/try-it/suppliers.xlsx (slice 1)')

    const types: ExcelCell[][] = [
      ['Name', 'Discount', 'Amount', 'Since', 'City', 'Website', 'Phone'],
    ]
    const spellings = ['Chennai', 'Mumbai', 'chennai', 'Pune', 'Chennai']
    for (let i = 1; i <= 20; i++) {
      types.push([
        `Supplier ${i}`,
        { t: 'n', v: [0.125, 0.08, 0.1][i % 3], z: '0.0%' },
        { t: 'n', v: 1200 + i * 10.5, z: '"₹"#,##0.00' },
        i === 1 ? '25/12/2020' : `${String((i % 12) + 1).padStart(2, '0')}/02/2021`,
        spellings[i % 5],
        i % 2 ? 'acme.in' : 'https://kovai.in',
        i % 2 ? '044-2345 6789' : '+91 98000 40001',
      ])
    }
    await writeFile(new URL('every-type.xlsx', dir), buildSheet(types, 'Suppliers'))
    this.logger.success('Wrote tmp/try-it/every-type.xlsx (slice 2)')

    const messy: ExcelCell[][] = [['Supplier list 2026'], [], ['Supplier name', 'Code', 'City']]
    for (let row = 4; row <= 23; row++) {
      messy.push([`Supplier ${row}`, row === 8 || row === 20 ? 'SUP-007' : `V-${row}`, 'Chennai'])
    }
    await writeFile(
      new URL('messy.xlsx', dir),
      buildWorkbook([
        { name: 'Read me', rows: [['How to use this file'], ['Keep the codes as they are']] },
        { name: 'Suppliers', rows: messy },
        {
          name: 'Archive',
          hidden: true,
          rows: [
            ['Old name', 'Old code'],
            ['Archived', 'A-1'],
          ],
        },
      ])
    )
    this.logger.success('Wrote tmp/try-it/messy.xlsx (slice 3)')

    const fixes: ExcelCell[][] = [['Supplier name', 'Rating', 'Quantity']]
    for (let row = 2; row <= 21; row++) {
      fixes.push([
        row === 9 ? null : `Supplier ${row}`,
        row === 17 || row === 18 ? 'n/a' : 4,
        row === 5 ? 3.5 : row === 6 ? 2.5 : 10,
      ])
    }
    await writeFile(new URL('rows-to-fix.xlsx', dir), buildSheet(fixes, 'Suppliers'))
    this.logger.success('Wrote tmp/try-it/rows-to-fix.xlsx (slice 4)')

    const [products, prices] = productFiles()
    await writeFile(new URL('products.xlsx', dir), buildSheet(products, 'Products'))
    await writeFile(new URL('price-list.xlsx', dir), buildSheet(prices, 'Prices'))
    this.logger.success('Wrote tmp/try-it/products.xlsx and price-list.xlsx (slice 5)')

    const stock: ExcelCell[][] = [['Code', 'Name', 'Quantity']]
    for (let i = 1; i <= 5; i++) stock.push([`ST-${i}`, `Stock item ${i}`, i * 10])
    await writeFile(new URL('stock.xlsx', dir), buildSheet(stock, 'Stock'))
    const big: ExcelCell[][] = [['Item', 'Quantity']]
    for (let i = 1; i <= 50_000; i++) big.push([`Item ${i}`, i % 50])
    await writeFile(new URL('items-50000.xlsx', dir), buildSheet(big, 'Items'))
    this.logger.success('Wrote tmp/try-it/stock.xlsx and items-50000.xlsx (slice 7)')
  }
}

/**
 * Slice 5: ten products (Code, Name, Price in ₹, Discount), and a price
 * list for them: P-101 to P-103 unchanged, the rest repriced, and P-104's
 * Discount left blank, so it keeps its 5%.
 */
export function productFiles(): [ExcelCell[][], ExcelCell[][]] {
  const products: ExcelCell[][] = [['Code', 'Name', 'Price', 'Discount']]
  const prices: ExcelCell[][] = [['Code', 'Price', 'Discount']]
  const rupees = (v: number): ExcelCell => ({ t: 'n', v, z: '"₹"#,##0.00' })
  const percent = (v: number): ExcelCell => ({ t: 'n', v, z: '0%' })
  for (let i = 1; i <= 10; i++) {
    const code = `P-${100 + i}`
    products.push([code, `Product ${i}`, rupees(100 + i), percent(0.05)])
    prices.push([code, rupees(i <= 3 ? 100 + i : 200 + i), i === 4 ? null : percent(0.05)])
  }
  return [products, prices]
}
