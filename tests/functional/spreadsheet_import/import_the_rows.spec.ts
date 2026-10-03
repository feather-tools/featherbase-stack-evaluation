/**
 * Import the rows (tasks.md 7.2): the table changed after the preview, and
 * a large file.
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, importSheet, review, start } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { ImportCheckpoints } from '#imports/checkpoints'
import { lockTable } from '#tables/table_lock'

test.group('Import the rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    return () => stopWorker()
  })

  test('The table changed after the preview', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table, shape } = await makeTable(purchasing, 'Vendors', siraj, [
      'Name',
      { name: 'Email', type: 'email' },
    ])
    const rows: ExcelCell[][] = [['Name', 'Email']]
    for (let i = 1; i <= 6; i++)
      rows.push([`Vendor ${i}`, i === 2 || i === 5 ? null : `v${i}@acme.in`])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'vendors.xlsx',
      buildSheet(rows)
    )
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '6 will be added')
    const importId = await start(client, siraj, draft)

    // Someone makes Email required before the run begins.
    await db.from('data_columns').where('id', shape.columns[1].id!).update({ required: true })
    await db.from('data_tables').where('id', table.id).increment('schema_version', 1)
    await startWorker()
    const imp = await finished(importId)
    assert.equal(imp.added, 4)
    assert.equal(imp.sentToFix, 2)
    assert.equal(imp.moreToFix, 2)
    const page = await client.get(`/imports/${importId}`).withInertia().loginAs(siraj)
    assert.equal(page.inertiaProps.line.moreToFix, 2)
  })

  test('A large file', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [['Code', 'Name', 'Quantity']]
    for (let i = 1; i <= 50_000; i++) rows.push([`C-${i}`, `Item ${i}`, i % 97])
    // Watch the progress the import page shows ("<n> of 50,000 imported").
    const seen: { processed: number; total: number }[] = []
    app.container.swap(ImportCheckpoints, () => ({
      async afterBatch(importId: number) {
        const row = await db.from('imports').where('id', importId).first()
        seen.push({ processed: row.processed_rows, total: row.total_rows })
      },
    }))
    try {
      await startWorker()
      const imp = await importSheet(client, siraj, purchasing.id, 'items.xlsx', buildSheet(rows))
      assert.equal(imp.status, 'done')
      assert.equal(imp.added, 50_000)
      assert.lengthOf(seen, 50)
      assert.deepEqual(seen[0], { processed: 1000, total: 50_000 })
      assert.deepEqual(seen.at(-1), { processed: 50_000, total: 50_000 })
      const [count] = await db.from(`data.t_${imp.tableId}`).count('* as n')
      assert.equal(Number(count.n), 50_000)
    } finally {
      app.container.restore(ImportCheckpoints)
    }
  }).timeout(120_000)

  test('design [O1]: an import waiting for another import into its table says so', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }])
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'codes.xlsx',
      buildSheet([['Code'], ['P-1']])
    )
    const other = await db.transaction()
    let importId = 0
    try {
      await lockTable(other, table.id)
      await startWorker()
      importId = await start(client, siraj, draft)
      let note: string | null = null
      for (let i = 0; i < 50 && !note; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        const row = await db.from('imports').where('id', importId).first()
        note = row.progress_note
      }
      assert.equal(note, 'Waiting for another import into Products to finish')
    } finally {
      await other.commit()
    }
    const imp = await finished(importId)
    assert.equal(imp.status, 'done')
    assert.isNull(imp.progressNote)
  }).timeout(30_000)
})
