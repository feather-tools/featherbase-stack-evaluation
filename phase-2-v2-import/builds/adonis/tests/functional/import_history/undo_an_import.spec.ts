/**
 * Undo an import (tasks.md 6.2), and Q18: undo is refused while other rows
 * link to the rows it would remove.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, importSheet, start } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { actorFor } from '#access/actor'
import type { ImportLine } from '#shared/history'
import { lockTable } from '#tables/table_lock'

async function warning(client: any, user: User, importId: number) {
  const response = await client.get(`/imports/${importId}/undo`).accept('json').loginAs(user)
  response.assertStatus(200)
  return response.body() as { lines: string[]; blocked: boolean }
}

/** Undo, expecting it to succeed. */
async function undone(client: any, user: User, importId: number) {
  const response = await undo(client, user, importId)
  response.assertStatus(200)
}

function undo(client: any, user: User, importId: number) {
  return client.post(`/imports/${importId}/undo`).accept('json').withCsrfToken().loginAs(user)
}

async function lineOf(client: any, user: User, tableId: number, importId: number) {
  const response = await client
    .get(`/tables/${tableId}`)
    .qs({ tab: 'imports' })
    .withInertia()
    .loginAs(user)
  return (response.inertiaProps.imports as ImportLine[]).find((l) => l.id === importId)!
}

/** Sam changes records, as an edit by hand would leave them. */
async function changedBy(user: User, tableId: number, recordIds: number[]) {
  for (const id of recordIds) {
    await db.table('record_history').insert({
      table_id: tableId,
      record_id: id,
      version: 2,
      user_id: user.id,
      at: new Date(),
      action: 'updated',
      changes: JSON.stringify({}),
    })
  }
}

async function newSuppliers(client: any, rows = 40) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const sheet: ExcelCell[][] = [['Supplier name']]
  for (let i = 1; i <= rows; i++) sheet.push([`Supplier ${i}`])
  const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', buildSheet(sheet))
  return { siraj, purchasing, imp }
}

/** Products P-101 … P-110, and an import that updates 8 and adds 2 (P-901, P-902). */
async function productsImport(client: any, extra: ExcelCell[][] = [], header = ['Code', 'Price']) {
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
    Array.from({ length: 10 }, (_, i) => ({ Code: `P-${101 + i}`, Price: '100.00' }))
  )
  const rows: ExcelCell[][] = [header]
  for (let i = 1; i <= 8; i++) rows.push([`P-${100 + i}`, 150, ...header.slice(2).map(() => null)])
  rows.push(['P-901', 10, ...header.slice(2).map(() => 'note')])
  rows.push(['P-902', 12, ...header.slice(2).map(() => null)])
  rows.push(...extra)
  return { siraj, purchasing, table, ...(await run(client, siraj, purchasing.id, table.id, rows)) }
}

async function run(
  client: any,
  user: User,
  moduleId: number,
  tableId: number,
  rows: ExcelCell[][],
  columns = {}
) {
  const draft = await existingDraft(
    client,
    user,
    moduleId,
    tableId,
    'prices.xlsx',
    buildSheet(rows),
    {
      mode: 'update_and_add',
      columns,
    }
  )
  const imp = await finished(await start(client, user, draft))
  const added = await db
    .from('import_added_records')
    .where('import_id', imp.id)
    .orderBy('record_id')
  return { imp, addedIds: added.map((a) => Number(a.record_id)) }
}

test.group('Undo an import', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Undo a new table', async ({ client, assert }) => {
    const { siraj, imp } = await newSuppliers(client)
    const shown = await warning(client, siraj, imp.id)
    assert.deepEqual(shown, { lines: ['This removes Suppliers and its 40 rows.'], blocked: false })
    const response = await undo(client, siraj, imp.id)
    response.assertStatus(200)
    const table = await db.from('data_tables').where('id', imp.tableId!).first()
    assert.isNotNull(table.deleted_at)
    const after = await db.from('imports').where('id', imp.id).first()
    assert.equal(after.status, 'undone')
    assert.equal(after.undone_by, siraj.id)
  })

  test('Others have edited the new table', async ({ client, assert }) => {
    const { siraj, imp } = await newSuppliers(client)
    const sam = await makeUser('Sam')
    const records = await db.from(`data.t_${imp.tableId}`).orderBy('id').limit(3)
    await changedBy(
      sam,
      imp.tableId!,
      records.map((r) => Number(r.id))
    )
    const shown = await warning(client, siraj, imp.id)
    assert.deepEqual(shown.lines, [
      'This removes Suppliers and its 40 rows.',
      'Sam changed 3 rows since.',
    ])
    assert.isFalse(shown.blocked)
    await undone(client, siraj, imp.id)
  })

  test('Undo added rows', async ({ client, assert }) => {
    const { siraj, table, imp, addedIds } = await productsImport(client)
    assert.lengthOf(addedIds, 2)
    const shown = await warning(client, siraj, imp.id)
    assert.deepEqual(shown.lines, [
      'This removes the 2 rows it added.',
      "8 rows were updated; undo can't restore their old values.",
    ])
    await undone(client, siraj, imp.id)
    const left = await db.from(`data.t_${table.id}`).whereIn('id', addedIds)
    assert.lengthOf(left, 0)
    const all = await db.from(`data.t_${table.id}`)
    assert.lengthOf(all, 10)
    const removed = await db.from('record_history').where({ table_id: table.id, action: 'removed' })
    assert.deepEqual(
      removed.map((r) => r.note),
      ['import undone', 'import undone']
    )
  })

  test('Others have edited added rows', async ({ client, assert }) => {
    const { siraj, table, imp, addedIds } = await productsImport(client)
    const sam = await makeUser('Sam')
    await changedBy(sam, table.id, [addedIds[0]])
    const shown = await warning(client, siraj, imp.id)
    assert.include(shown.lines, 'Sam changed 1 of the 2 added rows since.')
    await undone(client, siraj, imp.id)
  })

  test('Rows from Rows to fix', async ({ client, assert }) => {
    const { siraj, table, imp } = await productsImport(client, [
      ['P-903', 'abc'],
      ['P-904', 'abc'],
      ['P-905', 'abc'],
    ])
    const waiting = await db.from('rows_to_fix').where('import_id', imp.id).orderBy('row_number')
    assert.lengthOf(waiting, 3)
    const price = await db.from('data_columns').where({ table_id: table.id, name: 'Price' }).first()
    const fixed = await RowsToFix.edit(
      actorFor(siraj),
      waiting[0].id,
      { [price.id]: '30' },
      waiting[0].version
    )
    assert.equal(fixed.status, 'added')
    await undone(client, siraj, imp.id)
    const codes = await db.from(`data.t_${table.id}`).select('*')
    assert.lengthOf(codes, 10)
    const rows = await db.from('rows_to_fix').where('import_id', imp.id).orderBy('row_number')
    assert.deepEqual(
      rows.map((r) => [r.status, r.discarded_reason]),
      [
        ['added', null],
        ['discarded', 'import undone'],
        ['discarded', 'import undone'],
      ]
    )
  })

  test('Columns the import added stay', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }])
    const { imp } = await run(
      client,
      siraj,
      purchasing.id,
      table.id,
      [
        ['Code', 'Notes'],
        ['P-1', 'Fragile'],
      ],
      { 2: { mapTo: 'add' } }
    )
    await undone(client, siraj, imp.id)
    const notes = await db.from('data_columns').where({ table_id: table.id, name: 'Notes' }).first()
    assert.exists(notes)
  })

  test("The table's owner undoes it", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const sam = await makeUser('Sam')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }])
    await grantTable(sam, table.id, 'editor')
    const { imp } = await run(client, sam, purchasing.id, table.id, [['Code'], ['P-1']])
    const line = await lineOf(client, siraj, table.id, imp.id)
    assert.isTrue(line.can.undo)
    await undone(client, siraj, imp.id)
  })

  test('An admin undoes it', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const sam = await makeUser('Sam')
    const admin = await makeUser('Admin', { admin: true })
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }])
    await grantTable(sam, table.id, 'editor')
    const { imp } = await run(client, sam, purchasing.id, table.id, [['Code'], ['P-1']])
    const line = await lineOf(client, admin, table.id, imp.id)
    assert.isTrue(line.can.undo)
    await undone(client, admin, imp.id)
  })

  test("Someone who can't undo", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const sam = await makeUser('Sam')
    const asha = await makeUser('Asha')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }])
    await grantTable(sam, table.id, 'editor')
    await grantTable(asha, table.id, 'editor')
    const { imp } = await run(client, asha, purchasing.id, table.id, [['Code'], ['P-1']])
    const line = await lineOf(client, sam, table.id, imp.id)
    assert.isFalse(line.can.undo)
    const refused = await undo(client, sam, imp.id)
    refused.assertStatus(403)
  })

  test('Other rows link to added rows', async ({ client, assert }) => {
    const { siraj, purchasing, table, imp, addedIds } = await productsImport(client)
    const { shape: orders } = await makeTable(purchasing, 'Orders', siraj, [
      'Order',
      { name: 'Product', type: 'link', linkTableId: table.id },
    ])
    for (const [i, product] of [addedIds[0], addedIds[0], addedIds[1]].entries()) {
      await db.table(`data.${orders.physical}`).insert({
        [orders.columns[0].physical!]: `O-${i + 1}`,
        [orders.columns[1].physical!]: product,
        created_at: new Date(),
        created_by: siraj.id,
        updated_at: new Date(),
        updated_by: siraj.id,
      })
    }
    const shown = await warning(client, siraj, imp.id)
    assert.isTrue(shown.blocked)
    assert.include(shown.lines, '3 rows of Orders link to rows this import added.')
    const response = await undo(client, siraj, imp.id)
    response.assertStatus(409)
    assert.equal(response.body().message, '3 rows of Orders link to rows this import added.')
    const left = await db.from(`data.t_${table.id}`).whereIn('id', addedIds)
    assert.lengthOf(left, 2)
    const after = await db.from('imports').where('id', imp.id).first()
    assert.equal(after.status, 'done')
  })

  test('Two people edited the rows', async ({ client, assert }) => {
    const { siraj, imp } = await newSuppliers(client)
    const sam = await makeUser('Sam')
    const asha = await makeUser('Asha')
    const firstRows = await db.from(`data.t_${imp.tableId}`).orderBy('id').limit(5)
    const records = firstRows.map((r) => Number(r.id))
    await changedBy(sam, imp.tableId!, records.slice(0, 3))
    await changedBy(asha, imp.tableId!, records.slice(2, 5))
    const shown = await warning(client, siraj, imp.id)
    assert.include(shown.lines, 'Sam and Asha changed 5 rows since.')
  })

  test('Three or more people edited the rows', async ({ client, assert }) => {
    const { siraj, imp } = await newSuppliers(client)
    const sam = await makeUser('Sam')
    const asha = await makeUser('Asha')
    const ravi = await makeUser('Ravi')
    const firstRows = await db.from(`data.t_${imp.tableId}`).orderBy('id').limit(7)
    const records = firstRows.map((r) => Number(r.id))
    await changedBy(sam, imp.tableId!, records.slice(0, 4))
    await changedBy(asha, imp.tableId!, records.slice(4, 6))
    await changedBy(ravi, imp.tableId!, records.slice(6, 7))
    const shown = await warning(client, siraj, imp.id)
    assert.include(shown.lines, 'Sam, Asha and 1 other changed 7 rows since.')
  })

  test('final spec: undo is refused while an import into the table runs', async ({
    client,
    assert,
  }) => {
    const { siraj, table, imp } = await productsImport(client)
    const running = await db.transaction()
    try {
      await lockTable(running, table.id)
      const response = await undo(client, siraj, imp.id)
      response.assertStatus(409)
      assert.equal(
        response.body().message,
        'An import into Products is running; try again in a moment.'
      )
    } finally {
      await running.rollback()
    }
    const after = await db.from('imports').where('id', imp.id).first()
    assert.equal(after.status, 'done')
  }).timeout(30_000)

  test('H11: one updated row is "its" old values', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(
      purchasing,
      'Products',
      siraj,
      [{ name: 'Code', key: true }, 'Name'],
      [{ Code: 'P-1', Name: 'Bolt' }]
    )
    const { imp } = await run(client, siraj, purchasing.id, table.id, [
      ['Code', 'Name'],
      ['P-1', 'Bolt 2'],
      ['P-2', 'Nut'],
    ])
    const shown = await warning(client, siraj, imp.id)
    assert.include(shown.lines, "1 row was updated; undo can't restore its old values.")
  })

  test('Other rows link to a table the import created', async ({ client, assert }) => {
    const { siraj, purchasing, imp } = await newSuppliers(client, 5)
    const { shape: orders } = await makeTable(purchasing, 'Orders', siraj, [
      'Order',
      { name: 'Supplier', type: 'link', linkTableId: imp.tableId! },
    ])
    const records = await db.from(`data.t_${imp.tableId}`).orderBy('id').limit(2)
    for (const [i, supplier] of [records[0].id, records[0].id, records[1].id].entries()) {
      await db.table(`data.${orders.physical}`).insert({
        [orders.columns[0].physical!]: `O-${i + 1}`,
        [orders.columns[1].physical!]: supplier,
        created_at: new Date(),
        created_by: siraj.id,
        updated_at: new Date(),
        updated_by: siraj.id,
      })
    }
    const shown = await warning(client, siraj, imp.id)
    assert.isTrue(shown.blocked)
    assert.include(shown.lines, '3 rows of Orders link to rows this import added.')
    const response = await undo(client, siraj, imp.id)
    response.assertStatus(409)
    assert.equal(response.body().message, '3 rows of Orders link to rows this import added.')
    const table = await db.from('data_tables').where('id', imp.tableId!).first()
    assert.isNull(table.deleted_at)
  })
})
