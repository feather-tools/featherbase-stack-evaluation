/**
 * Import the rows (tasks.md 4.2): the summary links to the rows that wait.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Import the rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("Rows that don't fit wait", async ({ visit, browserContext }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 41; row++)
      rows.push([`Supplier ${row}`, row === 17 || row === 31 ? 'n/a' : 4])
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', buildSheet(rows))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByText('38 will be added · 2 will go to Rows to fix').waitFor()
    await page.getByRole('button', { name: 'Import 38 rows' }).click()
    await page.getByText('38 added').waitFor({ timeout: 20_000 })
    await page.getByRole('link', { name: '2 sent to Rows to fix' }).click()
    await page.getByRole('tab', { name: 'Rows to fix (2)', selected: true }).waitFor()
  })
})
