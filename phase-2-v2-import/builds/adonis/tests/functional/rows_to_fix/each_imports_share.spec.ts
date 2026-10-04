/**
 * Rows to fix: Each import's share (tasks.md 6.3).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { actorFor } from '#access/actor'
import DataTable from '#models/data_table'
import type { ImportLine } from '#shared/history'

test.group("Rows to fix: Each import's share", (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Rows left from one import', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let i = 1; i <= 30; i++) rows.push([`Supplier ${i}`, i <= 18 ? 'n/a' : 4])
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
    assert.equal(imp.sentToFix, 18)
    const waiting = await db.from('rows_to_fix').where('import_id', imp.id).orderBy('row_number')
    const table = await DataTable.findOrFail(imp.tableId!)
    await RowsToFix.discard(
      actorFor(siraj),
      table,
      waiting.slice(0, 14).map((r) => r.id),
      'not needed'
    )
    const response = await client
      .get(`/tables/${imp.tableId}`)
      .qs({ tab: 'imports' })
      .withInertia()
      .loginAs(siraj)
    const [line] = response.inertiaProps.imports as ImportLine[]
    assert.equal(line.leftToFix, '4 of 18 left to fix')
  })
})
