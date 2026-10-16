/**
 * Import the rows (final spec): a mapped column is gone, someone took the
 * name first, waiting for another import, run again after a column is
 * gone; and See past imports: a restored table's imports.
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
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
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { ImportCheckpoints } from '#imports/checkpoints'
import { lockNewTable, lockTable } from '#tables/table_lock'
import type { ImportLine } from '#shared/history'

async function lineOf(client: any, user: User, importId: number) {
  const response = await client.get('/imports').withInertia().loginAs(user)
  return (response.inertiaProps.imports as ImportLine[]).find((l) => l.id === importId)!
}

/** Someone removes a column, as the table designer would: its metadata and its data. */
async function removeColumn(tableId: number, name: string) {
  const column = await db.from('data_columns').where({ table_id: tableId, name }).first()
  await db.from('data_columns').where('id', column.id).delete()
  await db.rawQuery(`ALTER TABLE data.t_${tableId} DROP COLUMN c_${column.id}`)
}

async function productsWithNotes() {
  const siraj = await makeUser('Siraj', { admin: true })
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const { table, shape } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [{ name: 'Code', key: true }, 'Notes'],
    [{ Code: 'P-1', Notes: 'old' }]
  )
  return { siraj, purchasing, table, shape }
}

test.group('Import the rows (final spec)', (group) => {
  group.each.setup(async () => {
    await resetState()
    return async () => {
      await stopWorker()
      app.container.restore(ImportCheckpoints)
    }
  })

  test('A mapped column is gone', async ({ client, assert }) => {
    const { siraj, purchasing, table, shape } = await productsWithNotes()
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'notes.xlsx',
      buildSheet([
        ['Code', 'Notes'],
        ['P-1', 'new'],
      ])
    )
    const reviewed = await review(client, siraj, draft, 'preview')
    assert.deepEqual(reviewed.blockers, [])
    // What the page sends on Import: the mapping I saw.
    const pinned = {
      ...draft,
      columns: { 2: { mapTo: shape.columns[1].id!, mapToName: 'Notes' } },
    }
    await removeColumn(table.id, 'Notes')
    const response = await client
      .post('/imports')
      .accept('json')
      .json({ draft: pinned })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(422)
    assert.equal(response.body().message, 'Notes no longer exists in Products; start a new import.')
    assert.lengthOf(await db.from('imports'), 0)
  })

  test('Run again after a column is gone', async ({ client, assert }) => {
    const { siraj, purchasing, table } = await productsWithNotes()
    app.container.swap(ImportCheckpoints, () => ({
      async afterBatch() {
        throw new Error('forced')
      },
    }))
    await startWorker()
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'notes.xlsx',
      buildSheet([
        ['Code', 'Notes'],
        ['P-1', 'new'],
      ])
    )
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(imp.status, 'interrupted')
    await removeColumn(table.id, 'Notes')
    const response = await client
      .post(`/imports/${imp.id}/run-again`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(409)
    assert.equal(response.body().message, 'Notes no longer exists in Products; start a new import.')
    await imp.refresh()
    assert.equal(imp.status, 'interrupted')
  })

  test('Someone took the name first', async ({ client, assert }) => {
    // An admin, to see the app's Imports page: the import never had a table.
    const siraj = await makeUser('Siraj', { admin: true })
    const asha = await makeUser('Asha', { admin: true })
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await letCreateTables(asha, purchasing)
    const file = buildSheet([['Supplier name'], ['Acme']])
    const draftOf = async (user: User) => {
      const uploaded = await upload(client, user, 'suppliers.xlsx', file)
      return {
        uploadId: uploaded.body().uploadId,
        revision: 1,
        moduleId: purchasing.id,
        browser: BROWSER,
      }
    }
    const ashas = await start(client, asha, await draftOf(asha))
    const mine = await start(client, siraj, await draftOf(siraj))
    await startWorker()
    // Whichever runs first creates Suppliers; the other is the one that lost.
    const results = [await finished(ashas), await finished(mine)]
    assert.sameMembers(
      results.map((r) => r.status),
      ['done', 'interrupted']
    )
    const lost = results.find((r) => r.status === 'interrupted')!
    const loser = lost.createdBy === siraj.id ? siraj : asha
    const line = await lineOf(client, loser, lost.id)
    assert.equal(line.status, 'Interrupted')
    assert.equal(line.stopReason, 'Purchasing already has a table called Suppliers.')
    assert.equal(line.importInto?.name, 'Suppliers')
    const into = await client
      .post(`/imports/${lost.id}/import-into`)
      .accept('json')
      .withCsrfToken()
      .loginAs(loser)
    into.assertStatus(200)
    assert.match(
      into.body().url,
      new RegExp(
        `/modules/${purchasing.id}/import\\?upload=[0-9a-f-]{36}&into=${line.importInto!.tableId}$`
      )
    )
    // The wizard opens on the same file, into the table that took the name.
    const wizard = await client.get(into.body().url).withInertia().loginAs(loser)
    assert.equal(wizard.inertiaProps.start.tableId, line.importInto!.tableId)
    const again = await review(
      client,
      loser,
      {
        uploadId: wizard.inertiaProps.start.uploadId,
        revision: 1,
        moduleId: purchasing.id,
        browser: BROWSER,
        destination: { kind: 'existing', tableId: line.importInto!.tableId },
      },
      'preview'
    )
    assert.equal(again.preview!.headline, '1 will be added')
  })

  test('Waiting for another import', async ({ client, assert }) => {
    const { siraj, purchasing, table } = await productsWithNotes()
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'codes.xlsx',
      buildSheet([['Code'], ['P-2']])
    )
    const other = await db.transaction()
    let importId = 0
    try {
      await lockTable(other, table.id)
      await startWorker()
      importId = await start(client, siraj, draft)
      let status = ''
      for (let i = 0; i < 50 && status !== 'Queued'; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        const line = await lineOf(client, siraj, importId)
        status = line.status
      }
      assert.equal(status, 'Queued')
      await new Promise((resolve) => setTimeout(resolve, 500))
      const stillQueued = await lineOf(client, siraj, importId)
      assert.equal(stillQueued.status, 'Queued')
    } finally {
      await other.commit()
    }
    const finishedImport = await finished(importId)
    assert.equal(finishedImport.status, 'done')
    const done = await lineOf(client, siraj, importId)
    assert.equal(done.status, 'Done')
  }).timeout(30_000)

  test("A restored table's imports", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj', { admin: true })
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await startWorker()
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let i = 1; i <= 5; i++) rows.push([`S${i}`, i <= 2 ? 'n/a' : 4])
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet(rows),
      {
        2: { type: 'whole_number' },
      }
    )
    const undone = await client
      .post(`/imports/${imp.id}/undo`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    undone.assertStatus(200)
    const removedLine = await lineOf(client, siraj, imp.id)
    assert.isTrue(removedLine.tableRemoved)
    const restored = await client
      .post(`/tables/${imp.tableId}/restore`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    restored.assertStatus(200)
    const line = await lineOf(client, siraj, imp.id)
    assert.isFalse(line.tableRemoved)
    const page = await client
      .get(`/tables/${imp.tableId}`)
      .qs({ tab: 'rows-to-fix' })
      .withInertia()
      .loginAs(siraj)
    assert.equal(page.inertiaProps.rowsToFixCount, 2)
  })

  test('H8: a run waiting behind a frozen attempt on a new table says so', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj', { admin: true })
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet([['Name'], ['Acme']]))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    // A frozen earlier attempt still holds the new table's lock.
    const frozen = await db.transaction()
    let importId = 0
    try {
      await lockNewTable(frozen, purchasing.id, 'Suppliers')
      await startWorker()
      importId = await start(client, siraj, draft)
      let note: string | null = null
      for (let i = 0; i < 50 && !note; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100))
        const row = await db.from('imports').where('id', importId).first()
        note = row.progress_note
      }
      assert.equal(note, 'Waiting for another import into Suppliers to finish')
      const line = await lineOf(client, siraj, importId)
      assert.equal(line.status, 'Queued')
    } finally {
      await frozen.rollback()
    }
    const done = await finished(importId)
    assert.equal(done.status, 'done')
  }).timeout(30_000)

  test("H8: the app's connections end a transaction left idle", async ({ assert }) => {
    // Set on each connection: 60 s in the app, 25 s under the test runner
    // (bin/test.ts), distinct from the test database's own 20 s default.
    const { rows } = await db.rawQuery('SHOW idle_in_transaction_session_timeout')
    assert.equal(rows[0].idle_in_transaction_session_timeout, '25s')
  })

  test('Someone took the name first: a person who can view the table is offered Import into', async ({
    client,
    assert,
  }) => {
    const vera = await makeUser('Vera')
    const ed = await makeUser('Ed')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(vera, purchasing)
    await letCreateTables(ed, purchasing)
    const file = buildSheet([['Supplier name'], ['Acme']])
    const draftOf = async (user: User) => {
      const uploaded = await upload(client, user, 'suppliers.xlsx', file)
      return {
        uploadId: uploaded.body().uploadId,
        revision: 1,
        moduleId: purchasing.id,
        browser: BROWSER,
      }
    }
    // Vera's import creates Suppliers first; Ed's, started before, loses.
    const veras = await start(client, vera, await draftOf(vera))
    await startWorker()
    await finished(veras)
    const edsDraft = await draftOf(ed)
    await db.from('data_tables').update({ deleted_at: new Date() })
    const eds = await start(client, ed, edsDraft)
    await db.from('data_tables').update({ deleted_at: null })
    const lost = await finished(eds)
    assert.equal(lost.status, 'interrupted')
    const table = await db.from('data_tables').where('name', 'Suppliers').first()

    // Ed, not an admin, sees his import's page. He can't view Suppliers yet.
    const before = await client.get(`/imports/${eds}`).withInertia().loginAs(ed)
    assert.isNull(before.inertiaProps.line.importInto)
    await grantTable(ed, table.id, 'viewer')
    const page = await client.get(`/imports/${eds}`).withInertia().loginAs(ed)
    assert.equal(
      page.inertiaProps.line.stopReason,
      'Purchasing already has a table called Suppliers.'
    )
    assert.deepEqual(page.inertiaProps.line.importInto, { tableId: table.id, name: 'Suppliers' })
    // Running it again would only fail the same way.
    assert.isFalse(page.inertiaProps.line.canRunAgain)
  })
})
