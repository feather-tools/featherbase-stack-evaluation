/**
 * design.md [R5], not a scenario of its own: an editor open on a waiting row
 * survives a reload under it and never saves over someone else's change
 * (the earlier Adonis build's FAIL O/P/Q/R).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { actorFor } from '#access/actor'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'

test.group('Rows to fix: the editor under a reload', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('another person saves the row while my editor is open; Enter keeps my text and saves nothing', async ({
    client,
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 21; row++) {
      rows.push([`Supplier ${row}`, row === 17 ? 'n/a' : row === 18 ? 2.5 : 4])
    }
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet(rows),
      {
        '2': { type: 'whole_number' },
      }
    )
    const asha = await makeUser('Asha')
    await grantTable(asha, imp.tableId!, 'editor')
    const rating = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Rating' })
      .first()

    await browserContext.loginAs(siraj)
    const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    const row17 = page.getByRole('row', { name: /^Row 17/ })
    await row17.getByRole('button', { name: 'Edit Rating' }).click()
    const editor = page.getByLabel('Rating on row 17')
    await editor.fill('5')

    // Asha changes row 17 while my editor is open.
    const [waiting] = await db.from('rows_to_fix').where('import_id', imp.id)
    await RowsToFix.edit(actorFor(asha), waiting.id, { [rating.id]: 'still bad' }, waiting.version)

    // The list reloads under my editor (G4: a group fix on another row), so
    // its props now carry Asha's version of row 17.
    await page.getByRole('button', { name: 'Round all 1' }).click()
    await page.getByRole('tab', { name: 'Rows to fix (1)' }).waitFor()
    assert.equal(await editor.inputValue(), '5')

    // Enter sends the version my editor started from: nothing is saved, and
    // the editor keeps what I typed.
    await editor.press('Enter')
    await page
      .getByRole('alert')
      .getByText('Asha changed this row while you were editing it.', { exact: false })
      .waitFor()
    await row17.getByText('still bad').waitFor()
    assert.equal(await page.getByLabel('Rating on row 17').inputValue(), '5')
    const stored = await db.from('rows_to_fix').where('id', waiting.id).first()
    assert.equal(stored.status, 'open')
    assert.equal(stored.current_cells[rating.id].text, 'still bad')
  })
})
