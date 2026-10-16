/**
 * Import the rows (tasks.md 4.2): rows that don't fit wait in Rows to fix.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, start, upload } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

export function ratings(): ExcelCell[][] {
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= 41; row++) {
    rows.push([`Supplier ${row}`, row === 17 || row === 31 ? 'n/a' : (row % 5) + 1])
  }
  return rows
}

test.group('Import the rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("Rows that don't fit wait", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet(ratings()))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 38)
    assert.equal(imp.sentToFix, 2)
    assert.lengthOf(await db.from(`data.t_${imp.tableId}`), 38)

    const waiting = await db.from('rows_to_fix').where('import_id', imp.id).orderBy('row_number')
    assert.deepEqual(
      waiting.map((r) => [r.row_number, r.status, r.action, r.table_id]),
      [
        [17, 'open', 'add', imp.tableId],
        [31, 'open', 'add', imp.tableId],
      ]
    )
    const rating = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Rating' })
      .first()
    assert.deepEqual(waiting[0].original_cells[1], { kind: 'text', text: 'n/a' })
    assert.deepEqual(waiting[0].current_cells[rating.id], { kind: 'text', text: 'n/a' })
    assert.deepEqual(waiting[0].problems, [
      { column: 'Rating', columnId: rating.id, value: 'n/a', reason: { code: 'not_whole_number' } },
    ])

    const page = await client.get(`/imports/${imp.id}`).withInertia().loginAs(siraj)
    assert.equal(page.inertiaProps.line.sentToFix, 2)
  })
})
