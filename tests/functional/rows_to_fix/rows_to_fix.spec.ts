/**
 * Rows to fix (tasks.md 4.3): the list, group fixes, discarding, export.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import * as XLSX from 'xlsx'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { holdRows } from '#tests/support/waiting_rows'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import type { RowsToFixPage } from '#shared/rows_to_fix'

async function suppliersTable() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
    { name: 'Supplier name', required: true },
    { name: 'Rating', type: 'whole_number' },
    { name: 'Quantity', type: 'whole_number' },
    { name: 'City', type: 'single_choice', options: ['Chennai', 'Mumbai'] },
    { name: 'Notes', type: 'text' },
  ])
  const column = (name: string) => shape.columns.find((c) => c.name === name)!.id!
  return { siraj, purchasing, table, column }
}

async function pageOf(
  client: any,
  user: any,
  tableId: number,
  query: Record<string, unknown> = {}
) {
  const response = await client
    .get(`/tables/${tableId}`)
    .qs({ tab: 'rows-to-fix', ...query })
    .withInertia()
    .loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps.rowsToFix as RowsToFixPage
}

async function fix(client: any, user: any, tableId: number, body: Record<string, unknown>) {
  // The app's own client (Tuyau) always asks for JSON.
  return client
    .post(`/tables/${tableId}/rows-to-fix/fix`)
    .accept('json')
    .json(body)
    .withCsrfToken()
    .loginAs(user)
}

const recordsOf = (tableId: number) => db.from(`data.t_${tableId}`).orderBy('id')

test.group('Rows to fix: Rows wait until they are fixed', (group) => {
  group.each.setup(resetState)

  test('Filter by import', async ({ client, assert }) => {
    const { siraj, table } = await suppliersTable()
    const first = await holdRows(siraj, table, 'suppliers.xlsx', [
      { 'Supplier name': 'Acme', 'Rating': 'n/a' },
    ])
    await holdRows(siraj, table, 'vendors.csv', [{ 'Supplier name': 'Bharat', 'Rating': 'bad' }])
    const all = await pageOf(client, siraj, table.id)
    assert.equal(all.total, 2)
    const filtered = await pageOf(client, siraj, table.id, { import: first.id })
    assert.deepEqual(
      filtered.rows.map((r) => r.fileName),
      ['suppliers.xlsx']
    )
  })

  test('Filter by problem', async ({ client, assert }) => {
    const { siraj, table } = await suppliersTable()
    await holdRows(siraj, table, 'suppliers.xlsx', [
      { 'Supplier name': 'Acme', 'Rating': 'n/a' },
      { 'Supplier name': null, 'Rating': 4 },
    ])
    const page = await pageOf(client, siraj, table.id, { problem: "isn't a whole number" })
    assert.deepEqual(
      page.rows.map((r) => r.problems),
      ["Rating: “n/a” isn't a whole number"]
    )
    assert.includeMembers(page.problems, ["isn't a whole number", 'is blank'])
  })
})

test.group('Rows to fix: Fix a group at once', (group) => {
  group.each.setup(resetState)

  test('Round all', async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    await holdRows(siraj, table, 'stock.xlsx', [
      { 'Supplier name': 'A', 'Quantity': 3.5 },
      { 'Supplier name': 'B', 'Quantity': 2.5 },
      { 'Supplier name': 'C', 'Quantity': 4.25 },
    ])
    const page = await pageOf(client, siraj, table.id)
    const offer = page.fixes.find((f) => f.kind === 'round')!
    assert.equal(offer.label, 'Round all 3')
    const fixed1 = await fix(client, siraj, table.id, {
      kind: 'round',
      columnId: column('Quantity'),
    })
    fixed1.assertStatus(200)
    const records = await recordsOf(table.id)
    assert.deepEqual(
      records.map((r) => r[`c_${column('Quantity')}`]),
      ['4', '3', '4']
    )
    const notes = await db.from('record_history').where('table_id', table.id).select('note')
    assert.deepEqual(
      notes.map((n) => n.note),
      ['rounded', 'rounded', 'rounded']
    )
  })

  test('Add as an option', async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    await holdRows(siraj, table, 'suppliers.xlsx', [
      { 'Supplier name': 'A', 'City': 'Pune' },
      { 'Supplier name': 'B', 'City': 'pune' },
    ])
    const page = await pageOf(client, siraj, table.id)
    assert.isTrue(
      page.fixes.some((f) => f.kind === 'add_option' && f.label === 'Add Pune as an option')
    )
    const response = await fix(client, siraj, table.id, {
      kind: 'add_option',
      columnId: column('City'),
      value: 'Pune',
    })
    response.assertStatus(200)
    const city = await db.from('data_columns').where('id', column('City')).first()
    assert.deepEqual(city.options, ['Chennai', 'Mumbai', 'Pune'])
    assert.lengthOf(await recordsOf(table.id), 2)
  })

  test('Fill all with a value', async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    await holdRows(
      siraj,
      table,
      'suppliers.xlsx',
      Array.from({ length: 5 }, () => ({ 'Supplier name': null, 'Rating': 3 }))
    )
    const page = await pageOf(client, siraj, table.id)
    assert.isTrue(page.fixes.some((f) => f.kind === 'fill' && f.label === 'Fill all with…'))
    const fixed2 = await fix(client, siraj, table.id, {
      kind: 'fill',
      columnId: column('Supplier name'),
      value: 'Unknown',
    })
    fixed2.assertStatus(200)
    const records = await recordsOf(table.id)
    assert.lengthOf(records, 5)
    assert.isTrue(records.every((r) => r[`c_${column('Supplier name')}`] === 'Unknown'))
  })

  test('Fill only the selected rows', async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    await holdRows(
      siraj,
      table,
      'suppliers.xlsx',
      Array.from({ length: 5 }, () => ({ 'Supplier name': null, 'Rating': 3 }))
    )
    const page = await pageOf(client, siraj, table.id)
    const chosen = page.rows.slice(0, 2).map((r) => r.id)
    const fixed3 = await fix(client, siraj, table.id, {
      kind: 'fill',
      columnId: column('Supplier name'),
      value: 'Unknown',
      rowIds: chosen,
    })
    fixed3.assertStatus(200)
    assert.lengthOf(await recordsOf(table.id), 2)
    const after = await pageOf(client, siraj, table.id)
    assert.equal(after.total, 3)
  })

  test('Make the column Long text', async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    await holdRows(siraj, table, 'suppliers.xlsx', [
      { 'Supplier name': 'A', 'Notes': 'x'.repeat(300) },
    ])
    const page = await pageOf(client, siraj, table.id)
    assert.isTrue(
      page.fixes.some((f) => f.kind === 'make_long_text' && f.label === 'Make Notes Long text')
    )
    const fixed4 = await fix(client, siraj, table.id, {
      kind: 'make_long_text',
      columnId: column('Notes'),
    })
    fixed4.assertStatus(200)
    const notes = await db.from('data_columns').where('id', column('Notes')).first()
    assert.equal(notes.type, 'long_text')
    const [record] = await recordsOf(table.id)
    assert.equal(record[`c_${column('Notes')}`], 'x'.repeat(300))
  })

  test("A fixer who can't change the table", async ({ client, assert }) => {
    const { siraj, table, column } = await suppliersTable()
    const asha = await makeUser('Asha')
    await grantTable(asha, table.id, 'editor')
    await holdRows(siraj, table, 'suppliers.xlsx', [
      { 'Supplier name': 'A', 'City': 'Pune' },
      { 'Supplier name': 'B', 'Notes': 'x'.repeat(300) },
    ])
    const page = await pageOf(client, asha, table.id)
    assert.isFalse(page.fixes.some((f) => f.kind === 'add_option' || f.kind === 'make_long_text'))
    const refused = await fix(client, asha, table.id, {
      kind: 'add_option',
      columnId: column('City'),
      value: 'Pune',
    })
    refused.assertStatus(403)
  })
})

test.group('Rows to fix: Discard a row', (group) => {
  group.each.setup(resetState)

  test('Discard a row', async ({ client, assert }) => {
    const { siraj, table } = await suppliersTable()
    await holdRows(siraj, table, 'suppliers.xlsx', [{ 'Supplier name': 'A', 'Rating': 'n/a' }])
    const before = await pageOf(client, siraj, table.id)
    const [row] = before.rows
    const response = await client
      .post(`/tables/${table.id}/rows-to-fix/discard`)
      .json({ rowIds: [row.id], reason: 'duplicate of row 3' })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(200)
    const after = await pageOf(client, siraj, table.id)
    assert.equal(after.total, 0)
    const discarded = await pageOf(client, siraj, table.id, { status: 'discarded' })
    assert.deepEqual(
      discarded.rows.map((r) => [r.rowNumber, r.discardedReason]),
      [[row.rowNumber, 'duplicate of row 3']]
    )
    assert.lengthOf(await recordsOf(table.id), 0)
  })
})

test.group('Rows to fix: Export the list', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  const read = (bytes: Buffer) => {
    const wb = XLSX.read(bytes, { type: 'buffer' })
    return XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: null })
  }

  test('Export rows from one import', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Supplier name', 'Notes', 'Rating']]
    for (let row = 2; row <= 11; row++)
      rows.push([row === 4 ? null : `S${row}`, `note ${row}`, row === 4 || row === 7 ? 'n/a' : 4])
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet(rows),
      {
        '1': { required: true },
        '2': { skip: true },
        '3': { type: 'whole_number' },
      }
    )
    const response = await client
      .get(`/tables/${imp.tableId}/rows-to-fix/export`)
      .qs({ import: imp.id })
      .loginAs(siraj)
    response.assertStatus(200)
    assert.include(response.header('content-disposition'), '.xlsx')
    const sheet = read(response.body() as Buffer)
    assert.deepEqual(sheet[0], ['Row', 'Reason', 'Supplier name', 'Notes', 'Rating'])
    assert.deepEqual(sheet.slice(1), [
      [4, "Rating: “n/a” isn't a whole number; Supplier name: is blank", null, 'note 4', 'n/a'],
      [7, "Rating: “n/a” isn't a whole number", 'S7', 'note 7', 'n/a'],
    ])
  })

  test('H6: the problem filter lists only reasons rows still have', async ({ client, assert }) => {
    const { siraj, table } = await suppliersTable()
    await holdRows(siraj, table, 'vendors.csv', [{ 'Supplier name': 'Bharat', 'City': 'Pune' }])
    await holdRows(siraj, table, 'vendors.csv', [{ 'Supplier name': 'Kovai', 'City': 'Pune' }])
    // Pune becomes an option elsewhere; the rows' recheck clears their problem.
    const city = await db.from('data_columns').where({ table_id: table.id, name: 'City' }).first()
    await db
      .from('data_columns')
      .where('id', city.id)
      .update({ options: JSON.stringify([...city.options, 'Pune']) })
    const response = await client
      .get(`/tables/${table.id}`)
      .qs({ tab: 'rows-to-fix' })
      .withInertia()
      .loginAs(siraj)
    const page = response.inertiaProps.rowsToFix as RowsToFixPage
    assert.notInclude(page.problems, "isn't one of the options")
    // Two imports of one file name are told apart.
    assert.lengthOf(page.imports, 2)
    assert.isString(page.imports[0].createdAt)
  })

  test('Skipped columns in the export', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet([
        ['Supplier name', 'Notes', 'Rating'],
        ['Acme', 'Call before 10', 'n/a'],
        ['Kovai', 'Closed Sundays', 4],
      ]),
      { '2': { skip: true }, '3': { type: 'whole_number' } }
    )
    const response = await client
      .get(`/tables/${imp.tableId}/rows-to-fix/export`)
      .qs({ import: imp.id })
      .loginAs(siraj)
    const sheet = read(response.body() as Buffer)
    assert.deepEqual(sheet[0], ['Row', 'Reason', 'Supplier name', 'Notes', 'Rating'])
    assert.deepEqual(sheet[1].slice(2), ['Acme', 'Call before 10', 'n/a'])
  })

  test('Export rows from several imports', async ({ client, assert }) => {
    const { siraj, table } = await suppliersTable()
    await holdRows(siraj, table, 'suppliers.xlsx', [{ 'Supplier name': 'Acme', 'Rating': 'n/a' }])
    await holdRows(siraj, table, 'vendors.csv', [{ 'Supplier name': 'Bharat', 'City': 'Pune' }])
    const response = await client.get(`/tables/${table.id}/rows-to-fix/export`).loginAs(siraj)
    response.assertStatus(200)
    const sheet = read(response.body() as Buffer)
    assert.deepEqual(sheet[0], [
      'Row',
      'File',
      'Reason',
      'Supplier name',
      'Rating',
      'Quantity',
      'City',
      'Notes',
    ])
    assert.deepEqual(sheet[1].slice(0, 5), [
      2,
      'suppliers.xlsx',
      "Rating: “n/a” isn't a whole number",
      'Acme',
      'n/a',
    ])
    assert.deepEqual(sheet[2].slice(0, 3), [
      2,
      'vendors.csv',
      "City: “Pune” isn't one of the options",
    ])
  })
})
