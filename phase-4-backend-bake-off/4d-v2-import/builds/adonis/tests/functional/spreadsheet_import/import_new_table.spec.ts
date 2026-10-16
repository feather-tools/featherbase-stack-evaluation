/**
 * Import the rows into a new table, end to end through the HTTP API and a
 * real worker, checking what is stored (the browser test checks the screen).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import DataTable from '#models/data_table'
import { RecordStore } from '#records/record_store'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, review, start, upload } from '#tests/support/api_import'
import { buildSheet, excelDate } from '#tests/support/workbook_builder'

function suppliers() {
  const rows: any[][] = [['Supplier name', 'Code', 'Rating', 'Active', 'Since', 'Delivered at']]
  for (let i = 1; i <= 40; i++) {
    rows.push([
      ` Supplier ${i} `,
      `00${100 + i}`,
      (i % 5) + 1,
      i % 2 === 0 ? 'Yes' : 'No',
      { t: 'n', v: excelDate(2024, 6, 14), z: 'dd/mm/yyyy' },
      { t: 'n', v: excelDate(2024, 6, 14, 9, 45, 7, 250), z: 'dd/mm/yyyy hh:mm' },
    ])
  }
  return buildSheet(rows, 'Suppliers')
}

test.group('Import the rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('The new table opens with every row', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)

    const uploaded = await upload(client, siraj, 'suppliers-2026.xlsx', suppliers())
    uploaded.assertStatus(200)
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const preview = await review(client, siraj, draft, 'preview')
    assert.equal(preview.preview?.headline, '40 will be added')
    assert.equal(preview.preview?.button, 'Import 40 rows')

    const importId = await start(client, siraj, draft)
    const imp = await finished(importId)
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 40)
    assert.isTrue(imp.createdTable)

    const table = await DataTable.findOrFail(imp.tableId!)
    assert.equal(table.name, 'Suppliers')
    assert.equal(table.moduleId, purchasing.id)
    assert.equal(table.ownerId, siraj.id)

    const columns = await db.from('data_columns').where('table_id', table.id).orderBy('position')
    assert.deepEqual(
      columns.map((c) => [c.name, c.type]),
      [
        ['Supplier name', 'text'],
        ['Code', 'text'],
        ['Rating', 'whole_number'],
        ['Active', 'yes_no'],
        ['Since', 'date'],
        ['Delivered at', 'date_time'],
      ]
    )
    const physical = (name: string) => `c_${columns.find((c) => c.name === name).id}`
    const records = await db.from(`data.t_${table.id}`).orderBy('id')
    assert.lengthOf(records, 40)
    const first = records[0]
    assert.equal(first[physical('Supplier name')], 'Supplier 1') // trimmed
    assert.equal(first[physical('Code')], '00101') // leading zeros kept
    assert.equal(first[physical('Rating')], '2')
    assert.equal(first[physical('Active')], false)
    assert.equal(first[physical('Since')], '2024-06-14')
    // 09:45:07.250 India time is 04:15:07.250 UTC: the milliseconds are kept.
    assert.equal(first[physical('Delivered at')].toISOString(), '2024-06-14T04:15:07.250Z')
    assert.isTrue(records.every((r) => r.version === 1 && r.created_by === siraj.id))

    const history = await db.from('record_history').where('table_id', table.id)
    assert.lengthOf(history, 40)
    assert.isTrue(history.every((h) => h.action === 'added' && h.note === 'imported'))
    const added = await db.from('import_added_records').where('import_id', importId)
    assert.lengthOf(added, 40)
    const linked = await db
      .from('import_columns')
      .where('import_id', importId)
      .whereNotNull('column_id')
    assert.lengthOf(linked, 6)
  })

  test('F2: a number cell shown as 00043 is stored as "00043"', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: any[][] = [['Name', 'Code']]
    for (let i = 0; i < 5; i++) rows.push([`Supplier ${i}`, { t: 'n', v: 43 + i, z: '00000' }])
    const uploaded = await upload(client, siraj, 'codes.xlsx', buildSheet(rows))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const reviewed = await review(client, siraj, draft, 'columns')
    const code = reviewed.columns!.find((c) => c.header === 'Code')!
    assert.equal(code.type, 'text')
    assert.deepEqual(code.samples, ['00043', '00044', '00045'])
    const imp = await finished(await start(client, siraj, draft))
    const column = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Code' })
      .first()
    const first = await db.from(`data.t_${imp.tableId}`).orderBy('id').first()
    assert.equal(first[`c_${column.id}`], '00043')
  })

  test('F8: starting an import reuses the preview instead of checking every row again', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', suppliers())
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const original = RecordStore.prototype.check
    let checks = 0
    RecordStore.prototype.check = function (
      this: RecordStore,
      ...args: Parameters<typeof original>
    ) {
      checks++
      return original.apply(this, args)
    }
    try {
      await review(client, siraj, draft, 'preview')
      const afterPreview = checks
      await start(client, siraj, { ...draft, revision: 2 })
      assert.equal(checks, afterPreview, 'start re-ran the row check')
    } finally {
      RecordStore.prototype.check = original
    }
  })
})
