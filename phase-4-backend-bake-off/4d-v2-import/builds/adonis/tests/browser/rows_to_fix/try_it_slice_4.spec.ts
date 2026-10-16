/**
 * Slice 4's "Try it" in a real browser (headless Chromium): a file with
 * "n/a" ratings, a blank name and decimals; open Rows to fix; fix one row
 * by hand, "Round all", "Fill all with…", "Add Pune as an option"; export
 * what's left. Not a scenario of its own.
 *
 * "Pune" only fails against an existing City column, and importing into an
 * existing table is slice 5, so that part holds rows the way such an import
 * does (tests/support/waiting_rows.ts).
 */
import { test } from '@japa/runner'
import * as XLSX from 'xlsx'
import { readFileSync } from 'node:fs'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { makeTable } from '#tests/support/tables'
import { holdRows } from '#tests/support/waiting_rows'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Try it: Rows to fix', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('fix by hand, round, fill, add an option, export what is left', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)

    const rows: ExcelCell[][] = [['Supplier name', 'Rating', 'Quantity']]
    for (let row = 2; row <= 21; row++) {
      rows.push([
        row === 9 ? null : `Supplier ${row}`,
        row === 17 || row === 18 ? 'n/a' : 4,
        row === 5 ? 3.5 : row === 6 ? 2.5 : 10,
      ])
    }
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', buildSheet(rows))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('group', { name: 'Supplier name' }).getByLabel('Required').check()
    await page
      .getByRole('group', { name: 'Rating' })
      .getByLabel('Type')
      .selectOption('Whole number')
    await page
      .getByRole('group', { name: 'Quantity' })
      .getByLabel('Type')
      .selectOption('Whole number')
    await page.getByRole('group', { name: 'Quantity' }).getByText("2 of 20 don't fit").waitFor()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByText('15 will be added · 5 will go to Rows to fix').waitFor()
    await page.getByRole('button', { name: 'Import 15 rows' }).click()
    await page.getByRole('link', { name: '5 sent to Rows to fix' }).click()
    await page.getByRole('tab', { name: 'Rows to fix (5)', selected: true }).waitFor()

    // Fix row 17 by hand.
    const row17 = page.getByRole('row', { name: /^Row 17/ })
    await row17.getByRole('button', { name: 'Edit Rating' }).click()
    await page.getByLabel('Rating on row 17').fill('3')
    await page.getByLabel('Rating on row 17').press('Enter')
    await page.getByRole('tab', { name: 'Rows to fix (4)' }).waitFor()

    // Round all, then fill the blank name.
    await page.getByRole('button', { name: 'Round all 2' }).click()
    await page.getByRole('tab', { name: 'Rows to fix (2)' }).waitFor()
    await page.getByLabel('Fill Supplier name with').fill('Unknown')
    await page.getByRole('button', { name: 'Fill all with…' }).click()
    await page.getByRole('tab', { name: 'Rows to fix (1)' }).waitFor()

    // Export what is left: row 18.
    const download = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Export these rows' }).click()
    const downloaded = await download
    const file = await downloaded.path()
    const sheet = XLSX.read(readFileSync(file!), { type: 'buffer' })
    const lines = XLSX.utils.sheet_to_json<any[]>(sheet.Sheets[sheet.SheetNames[0]], { header: 1 })
    assert.deepEqual(lines[0], ['Row', 'Reason', 'Supplier name', 'Rating', 'Quantity'])
    assert.deepEqual(lines[1], [18, "Rating: “n/a” isn't a whole number", 'Supplier 18', 'n/a', 10])

    // Add Pune as an option, on a City column that exists.
    const { table } = await makeTable(purchasing, 'Vendors', siraj, [
      'Name',
      { name: 'City', type: 'single_choice', options: ['Chennai', 'Mumbai'] },
    ])
    await holdRows(siraj, table, 'vendors.xlsx', [
      { Name: 'A', City: 'Pune' },
      { Name: 'B', City: 'Pune' },
    ])
    const vendors = await visit(`/tables/${table.id}?tab=rows-to-fix`)
    await vendors.getByRole('button', { name: 'Add Pune as an option' }).click()
    await vendors.getByRole('tab', { name: 'Rows to fix (0)' }).waitFor()
    await vendors.getByRole('tab', { name: 'Records' }).click()
    await vendors.getByText('2 records').waitFor()
  })
})
