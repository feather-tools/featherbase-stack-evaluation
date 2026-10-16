/**
 * Fix a row: Fixing while an import runs (V10), in the browser: the
 * editor keeps what I typed and says why it wasn't saved.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { lockTable } from '#tables/table_lock'

test.group('Rows to fix: fixing while an import runs', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Fixing while an import runs', async ({ client, visit, browserContext, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 21; row++) rows.push([`Supplier ${row}`, row === 17 ? 'n/a' : 4])
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet(rows),
      {
        2: { type: 'whole_number' },
      }
    )
    await browserContext.loginAs(siraj)
    const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    const row17 = page.getByRole('row', { name: /^Row 17/ })
    await row17.getByRole('button', { name: 'Edit Rating' }).click()
    const editor = page.getByLabel('Rating on row 17')
    await editor.fill('3')

    const running = await db.transaction()
    try {
      await lockTable(running, imp.tableId!)
      await editor.press('Enter')
      await page
        .getByRole('alert')
        .getByText('An import into Suppliers is running; try again in a moment.')
        .waitFor({ timeout: 15_000 })
      assert.equal(await page.getByLabel('Rating on row 17').inputValue(), '3')
    } finally {
      await running.rollback()
    }
    // Once the import has finished, Enter saves it.
    await page.getByLabel('Rating on row 17').press('Enter')
    await page.getByRole('tab', { name: 'Rows to fix (0)' }).waitFor()
    assert.isFalse(await page.getByText('An import into Suppliers is running').isVisible())
  }).timeout(60_000)
})
