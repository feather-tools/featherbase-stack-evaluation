/**
 * F6 / design.md [R1d]: an import whose worker died never claims to be
 * running. Not a scenario of its own; it makes "An interrupted import" true
 * when the job itself is gone.
 */
import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import drive from '@adonisjs/drive/services/main'
import { utimes } from 'node:fs/promises'
import app from '@adonisjs/core/services/app'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeImportRow } from '#tests/support/api_import'
import { sweepStalledImports } from '#imports/sweep'
import { cleanPendingUploads } from '#imports/uploads'
import ImportJob from '#jobs/import_job'

const ago = (minutes: number) => DateTime.now().minus({ minutes })

test.group('Stalled imports', (group) => {
  group.each.setup(resetState)

  test('the sweep marks an import with no progress and no job Interrupted', async ({ assert }) => {
    const siraj = await makeUser('Siraj')
    const module = await makeModule('Purchasing')
    const dead = await makeImportRow(siraj, module.id, {
      startedAt: ago(5),
      progressAt: DateTime.fromISO('2026-10-02T05:12:00Z'),
    })
    const fresh = await makeImportRow(siraj, module.id, { startedAt: ago(5), progressAt: ago(1) })
    const queued = await makeImportRow(siraj, module.id, { startedAt: ago(5), progressAt: ago(5) })
    await ImportJob.dispatch({ importId: queued.id })

    await sweepStalledImports()

    await dead.refresh()
    assert.equal(dead.status, 'interrupted')
    assert.equal(dead.stopReason, 'The import stopped: no progress since 2 Oct 10:42.')
    await fresh.refresh()
    assert.equal(fresh.status, 'importing')
    await queued.refresh()
    assert.equal(queued.status, 'importing')
  })

  test('the import page says "no progress since" once progress is old', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const module = await makeModule('Purchasing')
    const stuck = await makeImportRow(siraj, module.id, {
      startedAt: ago(5),
      progressAt: DateTime.fromISO('2026-10-02T05:12:00Z'),
    })
    const page = await client.get(`/imports/${stuck.id}`).withInertia().loginAs(siraj)
    page.assertStatus(200)
    assert.equal(page.inertiaProps.line.stalled, 'No progress since 2 Oct 10:42.')
  })

  test('uploads left before Import was pressed are deleted after a day', async ({ assert }) => {
    const disk = drive.use()
    await disk.put('pending/1/old-upload', 'old')
    await disk.put('pending/1/old-upload.json', '{}')
    await disk.put('pending/1/new-upload', 'new')
    const old = new Date(Date.now() - 2 * 24 * 3600 * 1000)
    for (const key of ['pending/1/old-upload', 'pending/1/old-upload.json']) {
      await utimes(app.makePath('storage', key), old, old)
    }
    await cleanPendingUploads()
    assert.isFalse(await disk.exists('pending/1/old-upload'))
    assert.isFalse(await disk.exists('pending/1/old-upload.json'))
    assert.isTrue(await disk.exists('pending/1/new-upload'))
    await disk.delete('pending/1/new-upload')
  })
})
