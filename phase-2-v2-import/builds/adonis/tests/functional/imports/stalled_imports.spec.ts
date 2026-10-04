/**
 * F6 / design.md [R1d]: an import whose worker died never claims to be
 * running: its heartbeat stops, and the sweep marks it Interrupted. Not a
 * scenario of its own; it makes "An interrupted import" true when the job
 * itself is gone.
 */
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import drive from '@adonisjs/drive/services/main'
import { utimes } from 'node:fs/promises'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeImportRow } from '#tests/support/api_import'
import { sweepStalledImports } from '#imports/sweep'
import { cleanPendingUploads } from '#imports/uploads'
import ImportJob from '#jobs/import_job'

const ago = (minutes: number) => DateTime.now().minus({ minutes })

test.group('Stalled imports', (group) => {
  group.each.setup(resetState)

  test('the sweep marks an import whose worker has gone quiet Interrupted', async ({ assert }) => {
    const siraj = await makeUser('Siraj')
    const module = await makeModule('Purchasing')
    const quiet = DateTime.fromISO('2026-10-02T05:12:00Z')
    const dead = await makeImportRow(siraj, module.id, { startedAt: quiet, heartbeatAt: quiet })
    const alive = await makeImportRow(siraj, module.id, {
      startedAt: ago(5),
      heartbeatAt: DateTime.now().minus({ seconds: 10 }),
    })
    // A job left in the queue doesn't keep a dead worker's import running:
    // its next delivery would only find the attempt claimed.
    const requeued = await makeImportRow(siraj, module.id, { startedAt: quiet, heartbeatAt: quiet })
    await ImportJob.dispatch({ importId: requeued.id, attempt: 1 })
    const waiting = await makeImportRow(siraj, module.id, {})

    await sweepStalledImports()

    await dead.refresh()
    assert.equal(dead.status, 'interrupted')
    assert.equal(
      dead.stopReason,
      'The import stopped: its worker stopped responding at 2 Oct 10:42. Nothing was saved.'
    )
    await alive.refresh()
    assert.equal(alive.status, 'importing')
    await requeued.refresh()
    assert.equal(requeued.status, 'interrupted')
    await waiting.refresh()
    assert.equal(waiting.status, 'importing')
  })

  test('the import page says "no progress since" while a live worker makes no progress', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const module = await makeModule('Purchasing')
    const stuck = await makeImportRow(siraj, module.id, {
      startedAt: ago(5),
      heartbeatAt: DateTime.now(),
      progressAt: DateTime.fromISO('2026-10-02T05:12:00Z'),
    })
    const page = await client.get(`/imports/${stuck.id}`).withInertia().loginAs(siraj)
    page.assertStatus(200)
    assert.equal(page.inertiaProps.line.status, 'importing')
    assert.equal(page.inertiaProps.line.stalled, 'No progress since 2 Oct 10:42.')
  })

  test('uploads left before Import was pressed are deleted after a day', async ({ assert }) => {
    const disk = drive.use()
    await disk.put('pending/1/old-upload', 'old')
    await disk.put('pending/1/old-upload.json', '{}')
    await disk.put('pending/1/new-upload', 'new')
    const old = new Date(Date.now() - 2 * 24 * 3600 * 1000)
    for (const key of ['pending/1/old-upload', 'pending/1/old-upload.json']) {
      await utimes(`${process.env.DRIVE_ROOT}/${key}`, old, old)
    }
    await cleanPendingUploads()
    assert.isFalse(await disk.exists('pending/1/old-upload'))
    assert.isFalse(await disk.exists('pending/1/old-upload.json'))
    assert.isTrue(await disk.exists('pending/1/new-upload'))
    await disk.delete('pending/1/new-upload')
  })
})
