/**
 * Choose where the rows go (tasks.md 3.3).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { BROWSER, review, upload } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

const priceList: ExcelCell[][] = [
  ['Code', 'Name', 'Price'],
  ['P-101', 'Widget', 120],
  ['P-102', 'Gadget', 80],
]
const supplierFile: ExcelCell[][] = [
  ['Supplier name', 'Code', 'City'],
  ['Acme Traders', 'SUP-001', 'Chennai'],
]

async function people() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  const sales = await makeModule('Sales')
  await letCreateTables(siraj, purchasing)
  await letCreateTables(siraj, sales)
  return { siraj, purchasing, sales }
}

async function draftFor(
  client: any,
  user: any,
  moduleId: number,
  fileName: string,
  rows: ExcelCell[][]
) {
  const uploaded = await upload(client, user, fileName, buildSheet(rows))
  return { uploadId: uploaded.body().uploadId, revision: 1, moduleId, browser: BROWSER } as any
}

test.group('Choose where the rows go', (group) => {
  group.each.setup(resetState)

  test('I rename the new table', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const draft = await draftFor(client, siraj, purchasing.id, 'suppliers-2026.xlsx', supplierFile)
    const renamed = await review(
      client,
      siraj,
      { ...draft, destination: { kind: 'new', name: 'Vendors' } },
      'destination'
    )
    assert.deepEqual(renamed.destination, {
      kind: 'new',
      moduleId: purchasing.id,
      moduleName: 'Purchasing',
      name: 'Vendors',
    })
  })

  test('I choose another module', async ({ client, assert }) => {
    const { siraj, purchasing, sales } = await people()
    const draft = await draftFor(client, siraj, purchasing.id, 'suppliers-2026.xlsx', supplierFile)
    const moved = await review(
      client,
      siraj,
      { ...draft, destination: { kind: 'new', moduleId: sales.id } },
      'destination'
    )
    assert.equal(moved.destination?.kind === 'new' && moved.destination.moduleName, 'Sales')
  })

  test('An existing table is chosen', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table } = await makeTable(purchasing, 'Products', siraj, ['Code', 'Name', 'Price'])
    const draft = await draftFor(client, siraj, purchasing.id, 'price-list.xlsx', priceList)
    const reviewed = await review(client, siraj, draft, 'destination')
    assert.deepEqual(reviewed.destination, {
      kind: 'existing',
      tableId: table.id,
      tableName: 'Products',
      moduleName: 'Purchasing',
    })
  })

  test('I choose a new table instead', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    await makeTable(purchasing, 'Products', siraj, ['Code', 'Name', 'Price'])
    const draft = await draftFor(client, siraj, purchasing.id, 'price-list.xlsx', priceList)
    const reviewed = await review(
      client,
      siraj,
      { ...draft, destination: { kind: 'new' } },
      'destination'
    )
    assert.equal(reviewed.destination?.kind, 'new')
    assert.equal(reviewed.destination?.kind === 'new' && reviewed.destination.name, 'Price list')
  })

  test('The same module ranks first', async ({ client, assert }) => {
    const { siraj, purchasing, sales } = await people()
    const { table: salesProducts } = await makeTable(sales, 'Products', siraj, [
      'Code',
      'Name',
      'Price',
    ])
    const { table: buying } = await makeTable(purchasing, 'Products', siraj, [
      'Code',
      'Name',
      'Price',
    ])
    const draft = await draftFor(client, siraj, purchasing.id, 'price-list.xlsx', priceList)
    const reviewed = await review(client, siraj, draft, 'destination')
    assert.equal(
      reviewed.destination?.kind === 'existing' && reviewed.destination.tableId,
      buying.id
    )
    assert.deepEqual(
      reviewed.candidates.map((c) => [c.id, c.moduleName]),
      [
        [buying.id, 'Purchasing'],
        [salesProducts.id, 'Sales'],
      ]
    )
  })

  test('I search for a table', async ({ client, assert }) => {
    const { siraj, purchasing, sales } = await people()
    const stores = await makeModule('Stores')
    const sam = await makeUser('Sam')
    const { table: spareParts } = await makeTable(stores, 'Spare parts', siraj, ['Part'])
    const { table: salesSpares } = await makeTable(sales, 'Spares 2025', siraj, ['Part'])
    const { table: viewOnly } = await makeTable(purchasing, 'Old spare list', siraj, ['Part'])
    await makeTable(purchasing, 'Suppliers', siraj, ['Name'])
    await grantTable(sam, spareParts.id, 'editor')
    await grantTable(sam, salesSpares.id, { canAdd: true })
    await grantTable(sam, viewOnly.id, 'viewer')
    const response = await client.get('/imports/tables').qs({ q: 'spare' }).loginAs(sam)
    response.assertStatus(200)
    assert.deepEqual(
      response.body().tables.map((t: any) => [t.name, t.moduleName]),
      [
        ['Spare parts', 'Stores'],
        ['Spares 2025', 'Sales'],
      ]
    )
  })

  test('The name is taken', async ({ client, assert }) => {
    const { siraj, purchasing } = await people()
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Name'])
    const draft = await draftFor(client, siraj, purchasing.id, 'suppliers.xlsx', supplierFile)
    const reviewed = await review(
      client,
      siraj,
      { ...draft, destination: { kind: 'new', name: 'Suppliers' } },
      'destination'
    )
    assert.include(reviewed.blockers, 'Purchasing already has a table called Suppliers.')
    assert.deepEqual(reviewed.nameTakenBy, { id: table.id, name: 'Suppliers', canImportInto: true })
    const started = await client
      .post('/imports')
      .json({ draft: { ...draft, destination: { kind: 'new', name: 'Suppliers' } } })
      .withCsrfToken()
      .loginAs(siraj)
    started.assertStatus(422)
  })
})
