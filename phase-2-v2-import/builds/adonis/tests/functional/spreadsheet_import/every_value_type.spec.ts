/**
 * Slice 2's "Try it", end to end: a sheet with every value type goes
 * through the review and the worker. The run re-plans from the stored
 * choices, so this also proves it reads every cell the way the review did.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, importSheet, review, start, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

function sheet() {
  const cities = ['Chennai', 'Mumbai', 'chennai', 'Pune', 'Chennai'] // Chennai 8, chennai 4
  const rows: any[][] = [['Name', 'Discount', 'Amount', 'Since', 'City', 'Website', 'Phone']]
  for (let i = 1; i <= 20; i++) {
    rows.push([
      `Supplier ${i}`,
      { t: 'n', v: 0.125, z: '0.0%' },
      { t: 'n', v: 1200 + i, z: '"₹"#,##0.00' },
      i === 1 ? '25/12/2020' : `${String((i % 12) + 1).padStart(2, '0')}/02/2021`,
      cities[i % 5],
      i % 2 ? 'acme.in' : 'https://kovai.in',
      i % 2 ? '044-2345 6789' : '+91 98000 40001',
    ])
  }
  return buildSheet(rows, 'Suppliers')
}

test.group('Try it: every value type', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('the review shows each default, and the run stores each value as reviewed', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', sheet())
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }

    const reviewed = await review(client, siraj, draft, 'columns')
    const columns = reviewed.columns!
    const byName = Object.fromEntries(columns.map((c) => [c.header, c]))
    assert.equal(byName.Discount.type, 'percent')
    assert.equal(byName.Amount.type, 'currency')
    assert.equal(byName.Since.type, 'date')
    assert.equal(byName.City.type, 'single_choice')
    assert.equal(byName.Website.type, 'url')
    assert.equal(byName.Phone.type, 'phone')
    const notes = (name: string) => byName[name].notes.map((n) => n.text)
    assert.include(notes('Discount'), '1 decimal place, as most cells show')
    assert.include(notes('Amount'), '₹, as most cells show')
    assert.include(notes('Since'), 'Dates read as day/month')
    assert.include(notes('City'), 'chennai and Chennai merged as Chennai')
    assert.include(notes('Website'), 'https:// added to 10 links')
    assert.include(notes('Phone'), '10 phone numbers tidied')
    assert.include(notes('Phone'), 'Phones without a code read as India (+91)')
    assert.deepEqual(byName.Discount.samples, ['12.5%', '12.5%', '12.5%'])
    assert.deepEqual(byName.Amount.samples, ['₹1,201.00', '₹1,202.00', '₹1,203.00'])

    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 20)

    const cols = await db.from('data_columns').where('table_id', imp.tableId!).orderBy('position')
    const c = (name: string) => `c_${cols.find((x) => x.name === name).id}`
    assert.deepEqual(cols.find((x) => x.name === 'City').options, ['Mumbai', 'Chennai', 'Pune'])
    const [first, second] = await db.from(`data.t_${imp.tableId}`).orderBy('id').limit(2)
    assert.equal(first[c('Discount')], '12.5')
    assert.equal(first[c('Amount')], '1201.00')
    assert.equal(first[c('Since')], '2020-12-25')
    assert.equal(second[c('Since')], '2021-02-03')
    assert.equal(first[c('City')], 'Mumbai')
    assert.equal(first[c('Website')], 'https://acme.in')
    assert.equal(first[c('Phone')], '+91 44 2345 6789')
    assert.equal(second[c('Phone')], '+91 98000 40001')
  })

  test("V8: a new date column keeps its cells' format for showing its dates", async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'orders.xlsx',
      buildSheet([
        ['Order', 'Placed'],
        ['A-1', { t: 'n', v: 45457, z: 'd mmm yyyy' }],
        ['A-2', { t: 'n', v: 45458, z: 'd mmm yyyy' }],
      ])
    )
    const placed = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Placed' })
      .first()
    assert.equal(placed.date_format, 'd LLL yyyy')
  })

  test('I show seconds', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'deliveries.xlsx',
      buildSheet([
        ['Order', 'Delivered at'],
        ['A-1', { t: 'n', v: 45457.40633391204, z: 'dd/mm/yyyy hh:mm' }],
      ]),
      { 2: { timePrecision: 'second' } }
    )
    const column = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Delivered at' })
      .first()
    assert.equal(column.date_format, 'dd/MM/yyyy HH:mm:ss')
  })
})
