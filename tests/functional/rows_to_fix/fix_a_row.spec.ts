/**
 * Rows to fix: Fix a row (tasks.md 4.4).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import type { RowsToFixPage } from '#shared/rows_to_fix'

async function waitingRows(client: any, user: any, tableId: number) {
  const response = await client
    .get(`/tables/${tableId}`)
    .qs({ tab: 'rows-to-fix' })
    .withInertia()
    .loginAs(user)
  return response.inertiaProps.rowsToFix as RowsToFixPage
}

async function edit(
  client: any,
  user: any,
  rowId: number,
  cells: Record<string, string>,
  version: number
) {
  return client
    .patch(`/rows-to-fix/${rowId}`)
    .accept('json')
    .json({ cells, version })
    .withCsrfToken()
    .loginAs(user)
}

async function ratingsImport(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= 21; row++) rows.push([`Supplier ${row}`, row === 17 ? 'n/a' : 4])
  const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', buildSheet(rows), {
    '2': { type: 'whole_number' },
  })
  const rating = await db
    .from('data_columns')
    .where({ table_id: imp.tableId!, name: 'Rating' })
    .first()
  return { siraj, imp, rating }
}

test.group('Rows to fix: Fix a row', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('A fixed row joins the table', async ({ client, assert }) => {
    const { siraj, imp, rating } = await ratingsImport(client)
    const waiting = await waitingRows(client, siraj, imp.tableId!)
    const [row] = waiting.rows
    const response = await edit(client, siraj, row.id, { [rating.id]: '3' }, row.version)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'added')
    const records = await db.from(`data.t_${imp.tableId}`).orderBy('id')
    assert.lengthOf(records, 20)
    assert.equal(records.at(-1)[`c_${rating.id}`], '3')
    const added = await db.from('import_added_records').where('import_id', imp.id)
    assert.lengthOf(added, 20)
  })

  test('A repeated key is checked against the table', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Code', 'Name']]
    for (let row = 2; row <= 10; row++)
      rows.push([row === 3 || row === 9 ? 'P-101' : `P-${200 + row}`, `Item ${row}`])
    const imp = await importSheet(client, siraj, purchasing.id, 'products.xlsx', buildSheet(rows), {
      '1': { key: true },
    })
    const stored = await db.from('rows_to_fix').where('import_id', imp.id).first()
    assert.equal(stored.row_number, 9)
    assert.equal(stored.problems[0].reason.code, 'repeated_in_file')
    // Row 3 was added by the import, so row 9 is now checked against the table.
    const page = await waitingRows(client, siraj, imp.tableId!)
    assert.deepEqual(
      page.rows.map((r) => [r.rowNumber, r.problems]),
      [[9, 'Code: “P-101” already exists']]
    )
  })

  test("Still doesn't fit", async ({ client, assert }) => {
    const { siraj, imp, rating } = await ratingsImport(client)
    const waiting = await waitingRows(client, siraj, imp.tableId!)
    const [row] = waiting.rows
    const response = await edit(client, siraj, row.id, { [rating.id]: 'three' }, row.version)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'open')
    assert.equal(response.body().row.problems, "Rating: “three” isn't a whole number")
    assert.lengthOf(await db.from(`data.t_${imp.tableId}`), 19)
  })

  test('[R5] a save made from an old version is refused, naming who changed the row', async ({
    client,
    assert,
  }) => {
    const { siraj, imp, rating } = await ratingsImport(client)
    const asha = await makeUser('Asha')
    await grantTable(asha, imp.tableId!, 'editor')
    const waiting = await waitingRows(client, siraj, imp.tableId!)
    const [row] = waiting.rows
    const first = await edit(client, asha, row.id, { [rating.id]: 'still bad' }, row.version)
    first.assertStatus(200)
    const late = await edit(client, siraj, row.id, { [rating.id]: '5' }, row.version)
    late.assertStatus(409)
    assert.equal(
      late.body().message,
      "Asha changed this row while you were editing it. Your change wasn't saved; here is the row as it is now."
    )
    assert.equal(late.body().row.cells[rating.id], 'still bad')
    assert.lengthOf(await db.from(`data.t_${imp.tableId}`), 19)
  })
})
