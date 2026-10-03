/**
 * Slice 6's "Try it" in a real browser (headless Chromium): undo an import
 * that created a table and restore it from the trash; remove a table and
 * find its imports on the app's Imports page. Not a scenario of its own.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Try it: history and undo', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('undo, restore from the trash, remove, find on the Imports page', async ({
    client,
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj', { admin: true })
    siraj.timeZone = 'Asia/Kolkata'
    await siraj.save()
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name']]
    for (let i = 1; i <= 40; i++) rows.push([`Supplier ${i}`])
    const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', buildSheet(rows))
    await browserContext.loginAs(siraj)

    // Undo the import that created Suppliers.
    const page = await visit(`/tables/${imp.tableId}?tab=imports`)
    const line = page.getByRole('listitem', { name: 'Import of suppliers.xlsx' })
    await line.getByText('Done').waitFor()
    await line.getByText('40 added').waitFor()
    await line.getByRole('button', { name: 'Undo' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('This removes Suppliers and its 40 rows.').waitFor()
    await dialog.getByRole('button', { name: 'Undo import' }).click()

    // It's in the trash; restore it.
    await page.getByRole('heading', { name: 'Trash' }).waitFor()
    await page
      .getByRole('listitem', { name: 'Suppliers' })
      .getByRole('button', { name: 'Restore' })
      .click()
    await page.getByRole('heading', { name: 'Suppliers' }).waitFor()
    await page.getByText('40 records').waitFor()
    await page.getByRole('tab', { name: 'Imports' }).click()
    await page.getByText(/^Undone by Siraj, \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/).waitFor()
    assert.isFalse(await line.getByRole('button', { name: 'Undo' }).isVisible())

    // H2: the undone import's own page says so, by whom and when.
    await line.getByRole('link', { name: 'suppliers.xlsx' }).click()
    await page.getByRole('heading', { name: 'Undone suppliers.xlsx' }).waitFor()
    await page.getByText(/^Undone by Siraj, \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/).waitFor()
    assert.isFalse(await page.getByText('Interrupted').isVisible())
    await page.goBack()

    // Remove the table, and find its import on the app's Imports page.
    await page.getByRole('button', { name: 'Remove table' }).click()
    await page.getByRole('heading', { name: 'Modules' }).waitFor()
    await page.getByRole('link', { name: 'Imports' }).click()
    await page.getByRole('heading', { name: 'Imports' }).waitFor()
    await page
      .getByRole('listitem', { name: 'Import of suppliers.xlsx' })
      .getByText('into Suppliers (table removed)')
      .waitFor()
  })
})
