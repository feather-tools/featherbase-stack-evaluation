import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { mkdir, writeFile } from 'node:fs/promises'
import { buildSheet, excelDate, type ExcelCell } from '#tests/support/workbook_builder'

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
  }
}
