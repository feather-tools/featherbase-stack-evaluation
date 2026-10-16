/**
 * Preview the import (tasks.md 4.1, 5.3).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, existingDraft, finished, review, start, upload } from '#tests/support/api_import'
import { makeTable } from '#tests/support/tables'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import type { ColumnOverride } from '#shared/review'

/** 40 suppliers; Rating "n/a" on rows 17 and 31; Supplier name blank on row 9. */
function suppliers(): ExcelCell[][] {
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= 41; row++) {
    rows.push([
      row === 9 ? null : `Supplier ${row}`,
      row === 17 || row === 31 ? 'n/a' : (row % 5) + 1,
    ])
  }
  return rows
}

async function draftFor(
  client: any,
  rows: ExcelCell[][],
  columns: Record<string, ColumnOverride> = {}
) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet(rows))
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId: purchasing.id,
    browser: BROWSER,
    columns,
  }
  return { siraj, draft }
}

test.group('Preview the import', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Rows that will need fixing', async ({ client, assert }) => {
    const { siraj, draft } = await draftFor(client, suppliers(), { '1': { required: true } })
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '37 will be added · 3 will go to Rows to fix')
    assert.includeMembers(preview!.groups, [
      "Rating: isn't a whole number (2)",
      'Supplier name: is blank (1)',
    ])
  })

  test('Rows left out', async ({ client, assert }) => {
    const rows: ExcelCell[][] = [
      ['Supplier list 2026'],
      [],
      ['Supplier name', 'Code'],
      ['Acme', 'A1'],
      [],
      ['Bharat', 'B2'],
      [],
      [],
      ['Kovai', 'C3'],
    ]
    const { siraj, draft } = await draftFor(client, rows)
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.leftOut, 'Rows 1–2 above the header and 3 empty rows are not imported')
  })

  test('No row fits a new table', async ({ client, assert }) => {
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 41; row++) rows.push([`Supplier ${row}`, 'n/a'])
    const { siraj, draft } = await draftFor(client, rows, { '2': { type: 'whole_number' } })
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, 'No rows would be added; all 40 would go to Rows to fix.')
    assert.equal(preview!.button, 'Create the table and send 40 rows to Rows to fix')
  })

  test('I cancel', async ({ client, assert }) => {
    const clean = suppliers().map((row, i) => (i === 0 ? row : [`Supplier ${i}`, 4]))
    const { siraj, draft } = await draftFor(client, clean)
    await review(client, siraj, draft, 'preview')
    await review(client, siraj, draft, 'preview')
    // Cancelling is not pressing Import: nothing exists afterwards.
    assert.lengthOf(await db.from('imports'), 0)
    assert.lengthOf(await db.from('data_tables'), 0)
    const tables = await db.rawQuery(
      `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'data'`
    )
    assert.equal(tables.rows[0].n, 0)
    // And the table's first record later gets the number it would have got.
    const imp = await finished(await start(client, siraj, draft))
    const first = await db.from(`data.t_${imp.tableId}`).orderBy('id').first()
    assert.equal(Number(first.id), 1)
  })

  test("Updates can't be undone", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeProducts(siraj, purchasing)
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (let i = 1; i <= 8; i++) rows.push([`P-${100 + i}`, 500])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet(rows)
    )
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '8 will be updated')
    assert.equal(preview!.undoNote, "8 rows will be updated. Undo can't restore their old values.")
  })

  test('No row fits an existing table', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeProducts(siraj, purchasing)
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (let i = 1; i <= 10; i++) rows.push([`P-${100 + i}`, 'abc'])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet(rows)
    )
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(
      preview!.headline,
      'No rows would be added or updated; all 10 would go to Rows to fix.'
    )
    assert.equal(preview!.button, 'Send 10 rows to Rows to fix')
    assert.isUndefined(preview!.undoNote)
  })

  test('Several counts', async ({ client, assert }) => {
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
      Array.from({ length: 11 }, (_, i) => ({ Code: `P-${101 + i}`, Price: '100.00' }))
    )
    const rows: ExcelCell[][] = [['Code', 'Price']]
    for (let i = 1; i <= 8; i++) rows.push([`P-${100 + i}`, 500])
    for (let i = 9; i <= 11; i++) rows.push([`P-${100 + i}`, 100])
    rows.push(['P-901', 10], ['P-902', 12], ['P-903', 'abc'])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet(rows),
      { mode: 'update_and_add' }
    )
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(
      preview!.headline,
      '2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to fix'
    )
    assert.equal(preview!.button, 'Import 10 rows')
  })
})

/** "Products" with Code (key) and Price, P-101 to P-110 at ₹100. */
function makeProducts(owner: any, module: any) {
  return makeTable(
    module,
    'Products',
    owner,
    [
      { name: 'Code', key: true },
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
    ],
    Array.from({ length: 10 }, (_, i) => ({ Code: `P-${101 + i}`, Price: '100.00' }))
  )
}
