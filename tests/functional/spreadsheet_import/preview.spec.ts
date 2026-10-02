/**
 * Preview the import (tasks.md 4.1).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, review, start, upload } from '#tests/support/api_import'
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
})
