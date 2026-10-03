/**
 * Rows to fix: Fix a row (tasks.md 4.4, 5.5).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, importSheet, start } from '#tests/support/api_import'
import { makeTable } from '#tests/support/tables'
import { lockTable } from '#tables/table_lock'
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

  test('Someone else changed the row', async ({ client, assert }) => {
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
      "Asha changed this row while you were editing it. Your change wasn't saved."
    )
    assert.equal(late.body().row.cells[rating.id], 'still bad')
    assert.lengthOf(await db.from(`data.t_${imp.tableId}`), 19)
  })

  test('A fixed row updates its record', async ({ client, assert }) => {
    const { siraj, table, price, imp } = await priceImport(client, [
      ['Code', 'Price'],
      ['P-101', 120],
      ['P-104', 'abc'],
    ])
    const waiting = await waitingRows(client, siraj, table.id)
    const [row] = waiting.rows
    assert.equal(row.problems, "Price: “abc” isn't a number")
    assert.equal(row.action, 'update')
    const response = await edit(client, siraj, row.id, { [price.id]: '120' }, row.version)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'updated')
    const records = await db.from(`data.t_${table.id}`).orderBy('id')
    assert.lengthOf(records, 5)
    const p104 = records[3]
    assert.equal(p104[`c_${price.id}`], '120.00')
    assert.equal(p104[`c_${price.id - 1}`], 'P-104')
    assert.equal(p104.version, 2)
    const fixed = await db.from('rows_to_fix').where('id', row.id).first()
    assert.equal(fixed.record_id, p104.id)
    assert.equal(imp.updated, 1)
  })

  test('A corrected key is matched again', async ({ client, assert }) => {
    const { siraj, table, code, price } = await priceImport(client, [
      ['Code', 'Price'],
      ['P-900', 130],
    ])
    const waiting = await waitingRows(client, siraj, table.id)
    const [row] = waiting.rows
    assert.equal(row.problems, 'Code: “P-900” matches no row in Products')
    const response = await edit(client, siraj, row.id, { [code.id]: 'P-104' }, row.version)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'updated')
    const records = await db.from(`data.t_${table.id}`).orderBy('id')
    assert.lengthOf(records, 5)
    assert.equal(records[3][`c_${price.id}`], '130.00')
    const fixed = await db.from('rows_to_fix').where('id', row.id).first()
    assert.equal(fixed.matched_record, records[3].id)
  })

  test('Fixing while an import runs', async ({ client, assert }) => {
    const { siraj, imp, rating } = await ratingsImport(client)
    const waiting = await waitingRows(client, siraj, imp.tableId!)
    const [row] = waiting.rows

    // An import into the table holds it past the lock timeout: refused, nothing saved.
    const running = await db.transaction()
    try {
      await lockTable(running, imp.tableId!)
      const refused = await edit(client, siraj, row.id, { [rating.id]: '3' }, row.version)
      refused.assertStatus(409)
      assert.equal(
        refused.body().message,
        'An import into Suppliers is running; try again in a moment.'
      )
    } finally {
      await running.rollback()
    }
    const unchanged = await db.from('rows_to_fix').where('id', row.id).first()
    assert.equal(unchanged.version, row.version)
    assert.equal(unchanged.status, 'open')

    // An import that finishes within the wait: the fix is saved as soon as it does.
    const shortRun = await db.transaction()
    let fixing
    try {
      await lockTable(shortRun, imp.tableId!)
      fixing = edit(client, siraj, row.id, { [rating.id]: '3' }, row.version)
      fixing.catch(() => {})
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const meanwhile = await db.from('rows_to_fix').where('id', row.id).first()
      assert.equal(meanwhile.status, 'open')
    } finally {
      await shortRun.commit()
    }
    const saved = await fixing
    saved.assertStatus(200)
    assert.equal(saved.body().row.status, 'added')
  }).timeout(30_000)

  test('A row that starts to fit', async ({ client, assert }) => {
    const { siraj, table, code, imp } = await priceImport(client, [
      ['Code', 'Price'],
      ['P-900', 130],
    ])
    // Someone adds P-900 to Products.
    await db.table(`data.t_${table.id}`).insert({
      [`c_${code.id}`]: 'P-900',
      created_at: new Date(),
      created_by: siraj.id,
      updated_at: new Date(),
      updated_by: siraj.id,
    })
    const waiting = await waitingRows(client, siraj, table.id)
    const [row] = waiting.rows
    assert.isTrue(row.fitsNow)
    assert.equal(row.status, 'open')
    const stored = await db.from('rows_to_fix').where('import_id', imp.id).first()
    assert.equal(stored.status, 'open')
    // Saved only when someone chooses Save.
    const saved = await edit(client, siraj, row.id, {}, row.version)
    saved.assertStatus(200)
    assert.equal(saved.body().row.status, 'updated')
  })

  test("Editing isn't enough to add", async ({ client, assert }) => {
    const { siraj, imp, rating } = await ratingsImport(client)
    const asha = await makeUser('Asha')
    await grantTable(asha, imp.tableId!, { canView: true, canEdit: true })
    const waiting = await waitingRows(client, asha, imp.tableId!)
    const [row] = waiting.rows
    assert.isFalse(row.canSave)
    const response = await edit(client, asha, row.id, { [rating.id]: '3' }, row.version)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'open')
    assert.equal(response.body().row.cells[rating.id], '3')
    assert.isTrue(response.body().row.fitsNow)
    assert.lengthOf(await db.from(`data.t_${imp.tableId}`), 19)
    // Rows to be added can't be assigned to someone who can't add.
    const ravi = await makeUser('Ravi')
    await grantTable(ravi, imp.tableId!, { canView: true, canEdit: true })
    const assigned = await client
      .post(`/tables/${imp.tableId}/rows-to-fix/assign`)
      .accept('json')
      .json({ rowIds: [row.id], assigneeId: ravi.id })
      .withCsrfToken()
      .loginAs(siraj)
    assigned.assertStatus(422)
    assert.equal(assigned.body().message, "Ravi can't fix rows in Suppliers.")
    const discarded = await client
      .post(`/tables/${imp.tableId}/rows-to-fix/discard`)
      .accept('json')
      .json({ rowIds: [row.id], reason: 'duplicate' })
      .withCsrfToken()
      .loginAs(asha)
    discarded.assertStatus(200)
  })
})

/** "Products" P-101 … P-105 at ₹100, and an "Update matching rows" import of `rows` into it. */
async function priceImport(client: any, rows: ExcelCell[][]) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  const { table } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [
      { name: 'Code', key: true },
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
    ],
    Array.from({ length: 5 }, (_, i) => ({ Code: `P-${101 + i}`, Price: '100.00' }))
  )
  const draft = await existingDraft(
    client,
    siraj,
    purchasing.id,
    table.id,
    'prices.xlsx',
    buildSheet(rows)
  )
  const imp = await finished(await start(client, siraj, draft))
  const code = await db.from('data_columns').where({ table_id: table.id, name: 'Code' }).first()
  const price = await db.from('data_columns').where({ table_id: table.id, name: 'Price' }).first()
  return { siraj, table, imp, code, price }
}
