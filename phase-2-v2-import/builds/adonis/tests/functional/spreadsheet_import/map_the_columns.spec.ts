/**
 * Map the columns of an existing table (tasks.md 5.1).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, review, start } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

async function setUp() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  return { siraj, purchasing }
}

const byHeader = (columns: { header: string }[] | undefined, header: string) =>
  columns!.find((c) => c.header === header) as any

test.group('Map the columns of an existing table', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Columns map by name', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      'Supplier Name',
      { name: 'Rating', type: 'whole_number' },
    ])
    const file = buildSheet([
      ['supplier name', 'rating'],
      ['Acme Traders', 4],
      [null, 'n/a'],
      ['Kovai Mills', 5],
      ['Zen Spices', 3],
    ])
    const draft = await existingDraft(client, siraj, purchasing.id, table.id, 'vendors.xlsx', file)
    const reviewed = await review(client, siraj, draft, 'columns')
    const name = byHeader(reviewed.columns, 'supplier name')
    assert.equal(name.mapTo, shape.columns[0].id)
    assert.equal(name.name, 'Supplier Name')
    assert.deepEqual(name.samples, ['Acme Traders', 'Kovai Mills', 'Zen Spices'])
    assert.equal(name.fit, 'all 4 fit')
    const rating = byHeader(reviewed.columns, 'rating')
    assert.equal(rating.mapTo, shape.columns[1].id)
    assert.equal(rating.type, 'whole_number')
    assert.equal(rating.fit, "1 of 4 don't fit")
  })

  test('I change a mapping', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      'Supplier Name',
      'City',
    ])
    const file = buildSheet([
      ['Vendor', 'City'],
      ['Acme Traders', 'Chennai'],
      ['Kovai Mills', 'Coimbatore'],
    ])
    const nameId = shape.columns[0].id!
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'vendors.xlsx',
      file,
      {
        columns: { 1: { mapTo: nameId } },
      }
    )
    const reviewed = await review(client, siraj, draft, 'columns')
    assert.equal(byHeader(reviewed.columns, 'Vendor').mapTo, nameId)

    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 2)
    const records = await db.from(`data.${shape.physical}`).orderBy('id')
    assert.deepEqual(
      records.map((r) => [r[shape.columns[0].physical!], r[shape.columns[1].physical!]]),
      [
        ['Acme Traders', 'Chennai'],
        ['Kovai Mills', 'Coimbatore'],
      ]
    )
  })

  test('A file column with no match', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Supplier Name'])
    const file = buildSheet([
      ['Supplier Name', 'Notes'],
      ['Acme Traders', 'Call before 10'],
    ])
    const draft = await existingDraft(client, siraj, purchasing.id, table.id, 'vendors.xlsx', file)
    const reviewed = await review(client, siraj, draft, 'columns')
    const notes = byHeader(reviewed.columns, 'Notes')
    assert.equal(notes.mapTo, 'skip')
    assert.isTrue(notes.skip)
  })

  test('I add a column', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Supplier Name'])
    const file = buildSheet([
      ['Supplier Name', 'Notes'],
      ['Acme Traders', 'Call before 10'],
      ['Kovai Mills', 'Closed on Sundays'],
    ])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'vendors.xlsx',
      file,
      {
        columns: { 2: { mapTo: 'add' } },
      }
    )
    const reviewed = await review(client, siraj, draft, 'columns')
    const notes = byHeader(reviewed.columns, 'Notes')
    assert.equal(notes.mapTo, 'add')
    assert.equal(notes.type, 'text')
    assert.isNotEmpty(notes.why)

    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.status, 'done')
    const column = await db
      .from('data_columns')
      .where({ table_id: table.id, name: 'Notes' })
      .first()
    assert.equal(column.type, 'text')
    const records = await db.from(`data.t_${table.id}`).orderBy('id')
    assert.deepEqual(
      records.map((r) => r[`c_${column.id}`]),
      ['Call before 10', 'Closed on Sundays']
    )
  })
})
