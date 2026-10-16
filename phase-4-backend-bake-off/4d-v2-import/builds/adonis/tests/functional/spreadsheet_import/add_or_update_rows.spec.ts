/**
 * Add or update rows, and "A table column missing from the file" (tasks.md 5.2, 5.1).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
import type Module from '#models/module'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, review, start } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { describeProblems } from '#shared/messages'
import type { ImportDraft } from '#shared/review'

type Ctx = { siraj: User; purchasing: Module }

async function setUp(): Promise<Ctx> {
  return { siraj: await makeUser('Siraj'), purchasing: await makeModule('Purchasing') }
}

const code = (i: number) => `P-${100 + i}`

/** "Products": Code (key), Name, Price (₹), Discount (%), Barcode (unique), City; P-101 … P-110. */
async function products({ siraj, purchasing }: Ctx) {
  return makeTable(
    purchasing,
    'Products',
    siraj,
    [
      { name: 'Code', key: true },
      'Name',
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
      { name: 'Discount', type: 'percent', decimalPlaces: 0 },
      { name: 'Barcode', unique: true },
      'City',
    ],
    Array.from({ length: 10 }, (_, i) => ({
      Code: code(i + 1),
      Name: `Product ${i + 1}`,
      Price: '100.00',
      Discount: '5',
      Barcode: `890${i + 1}`,
      City: 'Chennai',
    }))
  )
}

async function importInto(
  client: any,
  { siraj, purchasing }: Ctx,
  tableId: number,
  rows: ExcelCell[][],
  choices: Partial<ImportDraft> = {}
) {
  const draft = await existingDraft(
    client,
    siraj,
    purchasing.id,
    tableId,
    'price-list.xlsx',
    buildSheet(rows),
    choices
  )
  return { draft, imp: await finished(await start(client, siraj, draft)) }
}

async function recordsOf(tableId: number) {
  const columns = await db.from('data_columns').where('table_id', tableId).orderBy('position')
  const rows = await db.from(`data.t_${tableId}`).orderBy('id')
  return rows.map((r) =>
    Object.fromEntries(columns.map((c) => [c.name, r[`c_${c.id}`]]))
  ) as Record<string, any>[]
}

async function waitingProblems(importId: number) {
  const rows = await db.from('rows_to_fix').where('import_id', importId).orderBy('row_number')
  return rows.map((r) => [r.row_number, describeProblems(r.problems)])
}

test.group('Add or update rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Add every row', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await makeTable(
      ctx.purchasing,
      'Suppliers',
      ctx.siraj,
      ['Supplier name'],
      [{ 'Supplier name': 'Old One' }]
    )
    const rows: ExcelCell[][] = [['Supplier name']]
    for (let i = 1; i <= 10; i++) rows.push([`New supplier ${i}`])
    const { imp } = await importInto(client, ctx, table.id, rows, { mode: 'add' })
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 10)
    const records = await recordsOf(table.id)
    assert.lengthOf(records, 11)
    assert.equal(records[0]['Supplier name'], 'Old One')
  })

  test('Update matching rows is chosen for me', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table, shape } = await products(ctx)
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'price-list.xlsx',
      buildSheet([
        ['Code', 'Price'],
        ['P-101', 120],
      ])
    )
    const reviewed = await review(client, ctx.siraj, draft, 'columns')
    assert.equal(reviewed.modes!.mode, 'update')
    assert.equal(reviewed.modes!.matchColumnId, shape.columns[0].id)
    assert.deepEqual(reviewed.modes!.offered, ['add', 'update', 'update_and_add'])
  })

  test('I change the mode', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'new-products.xlsx',
      buildSheet([
        ['Code', 'Name'],
        ['P-201', 'Bolt'],
        ['P-202', 'Nut'],
      ]),
      { mode: 'add' }
    )
    const reviewed = await review(client, ctx.siraj, draft, 'preview')
    assert.equal(reviewed.modes!.mode, 'add')
    assert.equal(reviewed.preview!.headline, '2 will be added')
  })

  test('Update matching rows', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (let i = 1; i <= 10; i++) rows.push([code(i), 200 + i])
    const { imp } = await importInto(client, ctx, table.id, rows)
    assert.equal(imp.mode, 'update')
    assert.equal(imp.updated, 10)
    assert.equal(imp.added, 0)
    const records = await recordsOf(table.id)
    assert.lengthOf(records, 10)
    assert.deepEqual(
      records.map((r) => [r.Code, r.Price, r.Name, r.Discount]),
      Array.from({ length: 10 }, (_, i) => [code(i + 1), `${201 + i}.00`, `Product ${i + 1}`, '5'])
    )
    const history = await db
      .from('record_history')
      .where({ table_id: table.id, action: 'updated' })
      .orderBy('record_id')
    assert.lengthOf(history, 10)
    assert.equal(history[0].version, 2)
  })

  test('Update matching rows and add the rest', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const rows: ExcelCell[][] = [['Code', 'Name', 'Price']]
    for (let i = 1; i <= 8; i++) rows.push([code(i), `Product ${i}`, 300])
    rows.push(['P-901', 'Washer', 10], ['P-902', 'Spring', 12])
    const { imp } = await importInto(client, ctx, table.id, rows, { mode: 'update_and_add' })
    assert.equal(imp.updated, 8)
    assert.equal(imp.added, 2)
    const records = await recordsOf(table.id)
    assert.lengthOf(records, 12)
    assert.deepEqual(
      records.slice(10).map((r) => [r.Code, r.Name]),
      [
        ['P-901', 'Washer'],
        ['P-902', 'Spring'],
      ]
    )
  })

  test('I match on another unique column', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table, shape } = await products(ctx)
    const barcode = shape.columns[4].id!
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'by-barcode.xlsx',
      buildSheet([
        ['Barcode', 'Price'],
        ['8901', 150],
        ['8902', 160],
      ]),
      { matchColumnId: barcode }
    )
    const reviewed = await review(client, ctx.siraj, draft, 'preview')
    assert.equal(reviewed.modes!.matchColumnId, barcode)
    assert.deepEqual(reviewed.blockers, [])
    const imp = await finished(await start(client, ctx.siraj, draft))
    assert.equal(imp.updated, 2)
    assert.equal(imp.matchColumnId, barcode)
    const records = await recordsOf(table.id)
    assert.deepEqual(
      records.slice(0, 3).map((r) => [r.Code, r.Price]),
      [
        ['P-101', '150.00'],
        ['P-102', '160.00'],
        ['P-103', '100.00'],
      ]
    )
  })

  test('A table with no key column', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await makeTable(ctx.purchasing, 'Vendors', ctx.siraj, [
      'Name',
      { name: 'Email', type: 'email', unique: true },
    ])
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'vendors.xlsx',
      buildSheet([
        ['Name', 'Email'],
        ['Acme', 'a@acme.in'],
      ])
    )
    const reviewed = await review(client, ctx.siraj, draft, 'columns')
    assert.equal(reviewed.modes!.mode, 'add')
  })

  test('I choose a unique column to match on', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table, shape } = await makeTable(ctx.purchasing, 'Vendors', ctx.siraj, [
      'Name',
      { name: 'Email', type: 'email', unique: true },
    ])
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'vendors.xlsx',
      buildSheet([
        ['Name', 'Email'],
        ['Acme', 'a@acme.in'],
      ]),
      { mode: 'update' }
    )
    const asked = await review(client, ctx.siraj, draft, 'columns')
    assert.isTrue(asked.modes!.askMatch)
    assert.isNull(asked.modes!.matchColumnId)
    assert.deepEqual(asked.modes!.matchColumns, [{ id: shape.columns[1].id!, name: 'Email' }])
    assert.include(asked.blockers, 'Choose the column to match rows on.')
    const chosen = await review(
      client,
      ctx.siraj,
      { ...draft, matchColumnId: shape.columns[1].id! },
      'columns'
    )
    assert.equal(chosen.modes!.matchColumnId, shape.columns[1].id)
    assert.deepEqual(chosen.blockers, [])
  })

  test('Nothing to match on', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await makeTable(ctx.purchasing, 'Visits', ctx.siraj, ['Visitor', 'Purpose'])
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'visits.xlsx',
      buildSheet([
        ['Visitor', 'Purpose'],
        ['Ravi', 'Audit'],
      ])
    )
    const reviewed = await review(client, ctx.siraj, draft, 'columns')
    assert.deepEqual(reviewed.modes!.offered, ['add'])
    assert.equal(reviewed.modes!.mode, 'add')
  })

  test('A blank cell keeps the value', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const { imp } = await importInto(client, ctx, table.id, [
      ['Code', 'Price', 'Discount'],
      ['P-104', 130, null],
      ['P-105', 140, { t: 'n', v: 0.1, z: '0%' }],
    ])
    assert.equal(imp.updated, 2)
    const records = await recordsOf(table.id)
    assert.deepEqual(
      records.slice(3, 5).map((r) => [r.Code, r.Price, r.Discount]),
      [
        ['P-104', '130.00', '5'],
        ['P-105', '140.00', '10'],
      ]
    )
  })

  test('A blank stays blank', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const { imp } = await importInto(
      client,
      ctx,
      table.id,
      [
        ['Code', 'Name', 'City'],
        ['P-301', 'Hinge', null],
      ],
      { mode: 'add' }
    )
    assert.equal(imp.added, 1)
    assert.equal(imp.sentToFix, 0)
    const records = await recordsOf(table.id)
    assert.deepEqual([records[10].Code, records[10].City], ['P-301', null])
  })

  test('Unchanged rows', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (let i = 1; i <= 10; i++) rows.push([code(i), i <= 3 ? 100 : 250])
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'price-list.xlsx',
      buildSheet(rows)
    )
    const reviewed = await review(client, ctx.siraj, draft, 'preview')
    assert.equal(reviewed.preview!.headline, '7 will be updated · 3 unchanged')
    const imp = await finished(await start(client, ctx.siraj, draft))
    assert.equal(imp.updated, 7)
    assert.equal(imp.unchanged, 3)
    const versions = await db.from(`data.t_${table.id}`).orderBy('id').select('version')
    assert.deepEqual(
      versions.map((v) => v.version),
      [1, 1, 1, 2, 2, 2, 2, 2, 2, 2]
    )
  })

  test('A key that matches nothing', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const { imp } = await importInto(client, ctx, table.id, [
      ['Code', 'Price'],
      ['P-101', 120],
      ['P-900', 90],
    ])
    assert.equal(imp.updated, 1)
    assert.equal(imp.sentToFix, 1)
    assert.deepEqual(await waitingProblems(imp.id), [
      [3, 'Code: “P-900” matches no row in Products'],
    ])
  })

  test('A blank key', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const { imp } = await importInto(client, ctx, table.id, [
      ['Code', 'Price'],
      [null, 90],
      ['P-101', 120],
    ])
    assert.deepEqual(await waitingProblems(imp.id), [[2, 'Code: is blank']])
  })

  test('The same key twice in the file', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (const c of ['P-102', 'P-101', 'P-103', 'P-104', 'P-105', 'P-106', 'P-107', 'P-101']) {
      rows.push([c, 111])
    }
    const { imp } = await importInto(client, ctx, table.id, rows)
    assert.deepEqual(await waitingProblems(imp.id), [[9, 'Code: “P-101” is also in row 3']])
  })

  test('An existing key when adding', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const { imp } = await importInto(
      client,
      ctx,
      table.id,
      [
        ['Code', 'Name'],
        ['P-101', 'Widget again'],
        ['P-401', 'Clamp'],
      ],
      { mode: 'add' }
    )
    assert.equal(imp.added, 1)
    assert.deepEqual(await waitingProblems(imp.id), [[2, 'Code: “P-101” already exists']])
  })

  test('A repeated unique value', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await makeTable(
      ctx.purchasing,
      'Vendors',
      ctx.siraj,
      ['Name', { name: 'Email', type: 'email', unique: true }],
      [{ Name: 'Acme', Email: 'a@acme.in' }]
    )
    const { imp } = await importInto(client, ctx, table.id, [
      ['Name', 'Email'],
      ['Acme again', 'a@acme.in'],
    ])
    assert.deepEqual(await waitingProblems(imp.id), [[2, 'Email: “a@acme.in” already exists']])
  })

  test('A table column missing from the file', async ({ client, assert }) => {
    const ctx = await setUp()
    const { table } = await products(ctx)
    const draft = await existingDraft(
      client,
      ctx.siraj,
      ctx.purchasing.id,
      table.id,
      'price-list.xlsx',
      buildSheet([
        ['Code', 'Name', 'Price'],
        ['P-101', 'Widget', 120],
        ['P-501', 'Latch', 40],
      ]),
      { mode: 'update_and_add' }
    )
    const reviewed = await review(client, ctx.siraj, draft, 'columns')
    assert.includeMembers(reviewed.table!.missing, ['City'])
    const imp = await finished(await start(client, ctx.siraj, draft))
    assert.equal(imp.updated, 1)
    assert.equal(imp.added, 1)
    const records = await recordsOf(table.id)
    assert.equal(records[0].City, 'Chennai')
    assert.equal(records[10].Code, 'P-501')
    assert.isNull(records[10].City)
  })
})
