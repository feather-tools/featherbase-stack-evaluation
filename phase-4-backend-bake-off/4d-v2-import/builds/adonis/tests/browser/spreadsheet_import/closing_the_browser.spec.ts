/**
 * Import the rows: Closing the browser (tasks.md 7.2).
 */
import { test } from '@japa/runner'
import { ImportHistory } from '#imports/import_history'
import { actorFor } from '#access/actor'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { finished } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Import the rows: closing the browser', (group) => {
  group.each.setup(async () => {
    await resetState()
    return () => stopWorker()
  })

  test('Closing the browser', async ({ visit, browserContext, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const rows: ExcelCell[][] = [['Supplier name', 'Code']]
    for (let i = 1; i <= 5000; i++) rows.push([`Supplier ${i}`, `S-${i}`])
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', buildSheet(rows))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByRole('button', { name: 'Import 5,000 rows' }).click()
    await page.waitForURL(/\/imports\/\d+$/)
    const importId = Number(page.url().split('/').pop())
    // I close the browser before the run has begun.
    await browserContext.close()

    await startWorker()
    const imp = await finished(importId, 60_000)
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 5000)
    // Its summary is in the table's import history.
    const [line] = await ImportHistory.lines(actorFor(siraj), { tableId: imp.tableId! })
    assert.equal(line.id, importId)
    assert.equal(line.status, 'Done')
    assert.equal(line.counts, '5,000 added')
  }).timeout(90_000)
})
