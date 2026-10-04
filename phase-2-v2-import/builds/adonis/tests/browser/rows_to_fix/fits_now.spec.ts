/**
 * Fix a row (final spec), in the browser: "Fits now" with Save, offered
 * only to someone with the right the row's action needs.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { actorFor } from '#access/actor'

test.group('Rows to fix: fits now', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("Editing isn't enough to add", async ({ client, visit, browserContext, assert }) => {
    const siraj = await makeUser('Siraj')
    const asha = await makeUser('Asha')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 6; row++) rows.push([`Supplier ${row}`, row === 4 ? 'n/a' : 4])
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
    await grantTable(asha, imp.tableId!, { canView: true, canEdit: true })
    const [waiting] = await db.from('rows_to_fix').where('import_id', imp.id)
    const rating = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Rating' })
      .first()
    await RowsToFix.edit(actorFor(asha), waiting.id, { [rating.id]: '3' }, waiting.version)

    await browserContext.loginAs(asha)
    const ashas = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    const row = ashas.getByRole('row', { name: /^Row 4/ })
    await row.getByText('Fits now').waitFor()
    assert.isFalse(await row.getByRole('button', { name: 'Save' }).isVisible())
    await ashas.close()

    await browserContext.clearCookies()
    await browserContext.loginAs(siraj)
    const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    await page
      .getByRole('row', { name: /^Row 4/ })
      .getByRole('button', { name: 'Save' })
      .click()
    await page.getByRole('tab', { name: 'Rows to fix (0)' }).waitFor()
  })
})
