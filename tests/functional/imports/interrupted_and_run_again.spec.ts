/**
 * Import the rows: An interrupted import, Run again (tasks.md 7.2), and the
 * guards around a worker that dies or wakes up late (asked for after
 * checkpoint 2).
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import {
  BROWSER,
  existingDraft,
  finished,
  makeImportRow,
  start,
  upload,
} from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { ImportCheckpoints } from '#imports/checkpoints'
import { ImportRunner } from '#imports/runner'
import { markInterrupted } from '#imports/status'
import type { ImportLine } from '#shared/history'

const tenThousand = () => {
  const rows: ExcelCell[][] = [['Code', 'Name']]
  for (let i = 1; i <= 10_000; i++) rows.push([`C-${i}`, `Item ${i}`])
  return buildSheet(rows)
}

async function setUp(client: any) {
  const siraj = await makeUser('Siraj', { admin: true })
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(client, siraj, 'items.xlsx', tenThousand())
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId: purchasing.id,
    browser: BROWSER,
  }
  return { siraj, purchasing, draft }
}

/** Swap the run's after-batch seam for this test. */
function afterBatch(hook: (importId: number, processed: number) => Promise<void>) {
  app.container.swap(ImportCheckpoints, () => ({ afterBatch: hook }))
}

async function historyLine(client: any, user: any, importId: number) {
  const response = await client.get('/imports').withInertia().loginAs(user)
  return (response.inertiaProps.imports as ImportLine[]).find((l) => l.id === importId)!
}

async function nothingLeftBehind(assert: any) {
  assert.lengthOf(await db.from('data_tables'), 0)
  assert.lengthOf(await db.from('data_columns'), 0)
  assert.lengthOf(await db.from('rows_to_fix'), 0)
  assert.lengthOf(await db.from('import_added_records'), 0)
  const { rows } = await db.rawQuery(
    "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'data'"
  )
  assert.equal(rows[0].n, 0)
}

test.group('Import the rows: interrupted, and run again', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return async () => {
      await stopWorker()
      app.container.restore(ImportCheckpoints)
    }
  })

  test('An interrupted import', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    afterBatch(async (_id, processed) => {
      if (processed === 5000) throw new Error('the server failed (forced by the test)')
    })
    const imp = await finished(await start(client, siraj, draft), 60_000)
    assert.equal(imp.status, 'interrupted')
    await nothingLeftBehind(assert)
    const line = await historyLine(client, siraj, imp.id)
    assert.equal(line.status, 'Interrupted')
    assert.isTrue(line.can.runAgain)
  }).timeout(90_000)

  test('Run again', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    let fail = true
    afterBatch(async (_id, processed) => {
      if (fail && processed === 5000) throw new Error('forced')
    })
    const importId = await start(client, siraj, draft)
    const first = await finished(importId, 60_000)
    assert.equal(first.status, 'interrupted')
    fail = false
    // Hold the second run at its first batch, so "Importing" can be seen.
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    afterBatch(async (_id, processed) => {
      if (processed === 1000) await held
    })
    const again = await client
      .post(`/imports/${importId}/run-again`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    again.assertStatus(200)
    // "Queued" until a worker starts it, then "Importing".
    const seen: string[] = []
    let running = await historyLine(client, siraj, importId)
    for (let i = 0; i < 100 && running.status !== 'Importing'; i++) {
      seen.push(running.status)
      await new Promise((resolve) => setTimeout(resolve, 50))
      running = await historyLine(client, siraj, importId)
    }
    assert.equal(running.status, 'Importing')
    assert.isTrue(seen.every((status) => status === 'Queued'))
    assert.isFalse(running.can.runAgain)
    release()
    const imp = await finished(importId, 60_000)
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 10_000)
    const done = await historyLine(client, siraj, importId)
    assert.equal(done.status, 'Done')
    assert.isFalse(done.can.runAgain)
    const twice = await client
      .post(`/imports/${importId}/run-again`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    twice.assertStatus(409)
  }).timeout(120_000)

  test('Run again shows Queued until its job starts', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    afterBatch(async () => {
      throw new Error('forced')
    })
    const importId = await start(client, siraj, draft)
    const first = await finished(importId, 60_000)
    assert.equal(first.status, 'interrupted')
    app.container.restore(ImportCheckpoints)
    // No worker runs, so the job can't start yet.
    await stopWorker()
    const again = await client
      .post(`/imports/${importId}/run-again`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    again.assertStatus(200)
    const waiting = await historyLine(client, siraj, importId)
    assert.equal(waiting.status, 'Queued')
    const page = await client.get(`/imports/${importId}`).withInertia().loginAs(siraj)
    assert.isTrue(page.inertiaProps.line.queued)
    await startWorker()
    const done = await finished(importId, 60_000)
    assert.equal(done.status, 'done')
  }).timeout(90_000)

  test('a worker that wakes up after its import was marked Interrupted commits nothing', async ({
    client,
    assert,
  }) => {
    const { siraj, draft } = await setUp(client)
    // While the run is between batches, the sweep decides its worker is dead.
    afterBatch(async (importId, processed) => {
      if (processed === 1000) await markInterrupted(importId, 'The import stopped (test).')
    })
    const importId = await start(client, siraj, draft)
    const imp = await finished(importId, 60_000)
    // Give the late worker time to reach its final statement.
    await new Promise((resolve) => setTimeout(resolve, 3000))
    await imp.refresh()
    assert.equal(imp.status, 'interrupted')
    assert.equal(imp.stopReason, 'The import stopped (test).')
    await nothingLeftBehind(assert)
  }).timeout(90_000)

  test('a worker whose import was run again while it was away commits nothing', async ({
    client,
    assert,
  }) => {
    const { siraj, draft } = await setUp(client)
    // While attempt 1 is between batches, it is marked Interrupted and run
    // again: the import is importing once more, but as attempt 2.
    afterBatch(async (importId, processed) => {
      if (processed !== 1000) return
      await markInterrupted(importId, 'The import stopped (test).')
      await db.rawQuery(
        `UPDATE imports SET status = 'importing', attempt = attempt + 1, started_at = NULL WHERE id = ?`,
        [importId]
      )
    })
    const importId = await start(client, siraj, draft)
    await new Promise((resolve) => setTimeout(resolve, 4000))
    const row = await db.from('imports').where('id', importId).first()
    assert.equal(row.status, 'importing')
    assert.equal(row.attempt, 2)
    await nothingLeftBehind(assert)
  }).timeout(60_000)

  test('rights taken away between Import and the run stop it', async ({ client, assert }) => {
    await stopWorker()
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(
      purchasing,
      'Products',
      siraj,
      [{ name: 'Code', key: true }, 'Name'],
      [{ Code: 'P-1', Name: 'Bolt' }]
    )
    const ed = await makeUser('Ed')
    await grantTable(ed, table.id, 'editor')
    const draft = await existingDraft(
      client,
      ed,
      purchasing.id,
      table.id,
      'names.xlsx',
      buildSheet([
        ['Code', 'Name'],
        ['P-1', 'Bolt 2'],
      ])
    )
    const importId = await start(client, ed, draft)
    await db
      .from('table_grants')
      .where({ table_id: table.id, user_id: ed.id })
      .update({ can_edit: false })
    await startWorker()
    const imp = await finished(importId)
    assert.equal(imp.status, 'interrupted')
    assert.equal(imp.stopReason, 'Stopped: you can no longer edit records in Products.')
  })

  test('a second delivery of an older attempt leaves the newer run alone', async ({ assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const imp = await makeImportRow(siraj, purchasing.id, {
      attempt: 2,
      startedAt: DateTime.now(),
      heartbeatAt: DateTime.now(),
    })
    const runner = await app.container.make(ImportRunner)
    await runner.run(imp.id, 1)
    await imp.refresh()
    assert.equal(imp.status, 'importing')
    assert.isNull(imp.stopReason)
  })
})

test.group('Import the rows: a worker that dies', (group) => {
  group.each.setup(async () => {
    await resetState()
    return async () => {
      await stopWorker()
      app.container.restore(ImportCheckpoints)
    }
  })

  test('an import whose worker has gone quiet for 30 s shows as stopped', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const quiet = DateTime.fromISO('2026-10-02T05:12:00Z')
    const dead = await makeImportRow(siraj, purchasing.id, {
      startedAt: quiet,
      heartbeatAt: quiet,
      progressAt: quiet,
    })
    const alive = await makeImportRow(siraj, purchasing.id, {
      startedAt: DateTime.now().minus({ seconds: 40 }),
      heartbeatAt: DateTime.now().minus({ seconds: 5 }),
    })
    const waiting = await makeImportRow(siraj, purchasing.id, {})
    const page = await client.get(`/imports/${dead.id}`).withInertia().loginAs(siraj)
    assert.equal(page.inertiaProps.line.status, 'interrupted')
    assert.equal(
      page.inertiaProps.line.stopReason,
      'The import stopped: its worker stopped responding at 2 Oct 10:42. Nothing was saved.'
    )
    await alive.refresh()
    assert.equal(alive.status, 'importing')
    await waiting.refresh()
    assert.equal(waiting.status, 'importing')
  })

  test('a live worker keeps its heartbeat while a batch is slow', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    let heartbeats: Date[] = []
    afterBatch(async (importId, processed) => {
      if (processed !== 1000) return
      // The heartbeat is 1 s under the test runner (5 s in the app).
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        const row = await db.from('imports').where('id', importId).first()
        heartbeats.push(row.heartbeat_at)
      }
    })
    await startWorker()
    const imp = await finished(await start(client, siraj, draft), 60_000)
    assert.equal(imp.status, 'done')
    heartbeats = heartbeats.map((h) => new Date(h))
    assert.isAbove(heartbeats.at(-1)!.getTime(), heartbeats[0].getTime())
  }).timeout(90_000)
})
