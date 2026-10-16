/**
 * Scenarios the final spec (80c8cec) names for behaviour the app already
 * had: one test each, named exactly after its scenario.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import {
  BROWSER,
  existingDraft,
  finished,
  importSheet,
  review,
  start,
  upload,
} from '#tests/support/api_import'
import { buildSheet, buildWorkbook, type ExcelCell } from '#tests/support/workbook_builder'
import { holdRows } from '#tests/support/waiting_rows'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { actorFor } from '#access/actor'
import { describeProblems } from '#shared/messages'
import type { ImportLine } from '#shared/history'

async function people() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  return { siraj, purchasing }
}

/** Products P-101 … P-105 at ₹100 with Name "Product <n>". */
async function products(siraj: any, purchasing: any) {
  return makeTable(
    purchasing,
    'Products',
    siraj,
    [
      { name: 'Code', key: true },
      'Name',
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
    ],
    Array.from({ length: 5 }, (_, i) => ({
      Code: `P-${101 + i}`,
      Name: `Product ${i + 1}`,
      Price: '100.00',
    }))
  )
}

const newDraft = (uploadId: string, moduleId: number) => ({
  uploadId,
  revision: 1,
  moduleId,
  browser: BROWSER,
})

test.group('Final spec: behaviour the app already had', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Samples as they will be stored', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const uploaded = await upload(
      client,
      siraj,
      'phones.xlsx',
      buildSheet([
        ['Supplier', 'Phone'],
        ['Acme', '044-2345 6789'],
        ['Kovai', '12'],
      ])
    )
    const reviewed = await review(
      client,
      siraj,
      { ...newDraft(uploaded.body().uploadId, purchasing.id), columns: { 2: { type: 'phone' } } },
      'columns'
    )
    const phone = reviewed.columns!.find((c) => c.header === 'Phone')!
    assert.deepEqual(phone.samples, ['+91 44 2345 6789', '12'])
  })

  test('A name written without spaces', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, ['Supplier name'])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'vendors.xlsx',
      buildSheet([['SupplierName'], ['Acme']])
    )
    const reviewed = await review(client, siraj, draft, 'columns')
    assert.equal(reviewed.columns![0].mapTo, shape.columns[0].id)
  })

  test('Letter case and spaces in a key', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table, shape } = await products(siraj, purchasing)
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet([
        ['Code', 'Price'],
        ['p-104 ', 150],
      ])
    )
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.updated, 1)
    const p104 = await db
      .from(`data.${shape.physical}`)
      .where(shape.columns[0].physical!, 'P-104')
      .first()
    assert.equal(p104[shape.columns[2].physical!], '150.00')
  })

  test('The stored spelling of the key stays', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table, shape } = await products(siraj, purchasing)
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet([
        ['Code', 'Name', 'Price'],
        ['p-104 ', 'Product 4', 100],
      ])
    )
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '1 unchanged')
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.unchanged, 1)
    const codes = await db
      .from(`data.${shape.physical}`)
      .orderBy('id')
      .select(shape.columns[0].physical!)
    assert.equal(codes[3][shape.columns[0].physical!], 'P-104')
  })

  test('A blank key when adding', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table } = await products(siraj, purchasing)
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'new.xlsx',
      buildSheet([
        ['Code', 'Name'],
        [null, 'Washer'],
        ['P-201', 'Bolt'],
      ]),
      { mode: 'add' }
    )
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.added, 1)
    const [waiting] = await db.from('rows_to_fix').where('import_id', imp.id)
    assert.equal(describeProblems(waiting.problems), 'Code: is blank')
  })

  test('Only a one-column sheet', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const uploaded = await upload(
      client,
      siraj,
      'notes.xlsx',
      buildWorkbook([
        { name: 'Blank', rows: [] },
        { name: 'Notes', rows: [['Note'], ['Call Acme'], ['Pay Kovai']] },
      ])
    )
    const reviewed = await review(
      client,
      siraj,
      newDraft(uploaded.body().uploadId, purchasing.id),
      'header'
    )
    assert.equal(reviewed.sheet, 'Notes')
  })

  test("Empty rows don't count towards the limit", async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const rows: ExcelCell[][] = [['Item']]
    for (let i = 1; i <= 50_000; i++) rows.push([`Item ${i}`])
    for (let i = 0; i < 200; i++) rows.push([{ t: 's', v: '' }])
    const uploaded = await upload(client, siraj, 'items.xlsx', buildSheet(rows))
    const reviewed = await review(
      client,
      siraj,
      newDraft(uploaded.body().uploadId, purchasing.id),
      'preview'
    )
    assert.deepEqual(reviewed.blockers, [])
    assert.equal(reviewed.preview!.headline, '50,000 will be added')
  }).timeout(60_000)

  test('A file over 50 MB', async ({ client, assert }) => {
    const { siraj } = await people()
    const big = Buffer.alloc(60 * 1024 * 1024, 0x41)
    const response = await upload(client, siraj, 'huge.csv', big)
    assert.oneOf(response.status(), [413, 422])
    assert.include(JSON.stringify(response.body()), 'This file is larger than 50 MB.')
  }).timeout(60_000)

  test("Adding isn't enough to download", async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const sam = await makeUser('Sam')
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet([['Name'], ['Acme']])
    )
    await grantTable(sam, imp.tableId!, { canView: true, canAdd: true })
    const response = await client
      .get(`/tables/${imp.tableId}`)
      .qs({ tab: 'imports' })
      .withInertia()
      .loginAs(sam)
    const [line] = response.inertiaProps.imports as ImportLine[]
    assert.isFalse(line.can.download)
  })

  test('I own the table I create', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet([['Name'], ['Acme']])
    )
    const table = await db.from('data_tables').where('id', imp.tableId!).first()
    assert.equal(table.owner_id, siraj.id)
    const grant = await db
      .from('table_grants')
      .where({ table_id: imp.tableId!, user_id: siraj.id })
      .first()
    assert.isTrue(grant.is_owner)
  })

  test('Typed text is read as the import read it', async ({ assert }) => {
    const siraj = await makeUser('Siraj')
    siraj.dateOrder = 'mdy'
    await siraj.save()
    const purchasing = await makeModule('Purchasing')
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      { name: 'Name', required: true },
      { name: 'Since', type: 'date' },
    ])
    // The import read Since in day/month order (holdRows reads as India does).
    await holdRows(siraj, table, 'suppliers.xlsx', [{ Name: null, Since: '25/12/2020' }])
    const [row] = await db.from('rows_to_fix').where('table_id', table.id)
    // The importer's own settings read month first; the column's recorded order wins.
    await db
      .from('imports')
      .where('id', row.import_id)
      .update({
        person_settings: JSON.stringify({
          timeZone: 'Asia/Kolkata',
          dateOrder: 'mdy',
          country: 'IN',
        }),
      })
    const fixed = await RowsToFix.edit(
      actorFor(siraj),
      row.id,
      { [shape.columns[0].id!]: 'Acme', [shape.columns[1].id!]: '11/02/2021' },
      row.version
    )
    assert.equal(fixed.status, 'added')
    const record = await db.from(`data.${shape.physical}`).first()
    assert.equal(record[shape.columns[1].physical!], '2021-02-11')
  })

  test('Samples as they will be stored: a Link column shows the matched rows', async ({
    client,
    assert,
  }) => {
    const { siraj, purchasing } = await people()
    const { table } = await makeTable(
      purchasing,
      'Suppliers',
      siraj,
      [{ name: 'Code', key: true }, 'Name'],
      [
        { Code: 'S-1', Name: 'Acme Traders' },
        { Code: 'S-2', Name: 'Kovai Mills' },
      ]
    )
    const uploaded = await upload(
      client,
      siraj,
      'orders.xlsx',
      buildSheet([
        ['Order', 'Supplier'],
        ['O-1', 'S-2'],
        ['O-2', 'acme traders'],
      ])
    )
    const reviewed = await review(
      client,
      siraj,
      {
        ...newDraft(uploaded.body().uploadId, purchasing.id),
        columns: { 2: { type: 'link', linkTableId: table.id } },
      },
      'columns'
    )
    const supplier = reviewed.columns!.find((c) => c.header === 'Supplier')!
    assert.deepEqual(supplier.samples, ['Kovai Mills', 'Acme Traders'])
  })
})
