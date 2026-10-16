/**
 * Rows to fix: Assign and discuss, in the browser (tasks.md 7.1).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Rows to fix: assign and discuss in the browser', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('assign two rows to Asha, filter by her, and comment', async ({
    client,
    visit,
    browserContext,
  }) => {
    const siraj = await makeUser('Siraj')
    const asha = await makeUser('Asha')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 11; row++) rows.push([`Supplier ${row}`, row % 3 === 0 ? 'n/a' : 4])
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
    await grantTable(asha, imp.tableId!, 'editor')
    await browserContext.loginAs(siraj)
    const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    await page.getByLabel('Select row 3').check()
    await page.getByLabel('Select row 6').check()
    await page.getByLabel('Assign 2 selected rows to').selectOption('Asha')
    await page
      .getByRole('row', { name: /^Row 3/ })
      .getByText('Assigned to Asha')
      .waitFor()
    await page.getByLabel('Assigned to').selectOption('Asha')
    await page.getByRole('row', { name: /^Row 9/ }).waitFor({ state: 'detached' })
    await page
      .getByRole('row', { name: /^Row 6/ })
      .getByRole('button', { name: 'Comments (0)' })
      .click()
    await page.getByLabel('Your comment').fill('The right rating is 3')
    await page.getByRole('button', { name: 'Comment', exact: true }).click()
    await page.getByRole('dialog').getByText('The right rating is 3').waitFor()
    await page.getByRole('dialog').getByText('Siraj').waitFor()
  })
})
