/**
 * H13 (VERIFY-4): a refused Run again or Restore shows the server's sentence
 * on the page, never Inertia's error overlay.
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, start } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'
import { ImportCheckpoints } from '#imports/checkpoints'

const OVERLAY = 'All Inertia requests must receive a valid Inertia response'

test.group('Refused Run again and Restore, in the browser', (group) => {
  group.each.setup(async () => {
    await resetState()
    return async () => {
      await stopWorker()
      app.container.restore(ImportCheckpoints)
    }
  })

  test('Run again after a column is gone', async ({ client, visit, browserContext, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(
      purchasing,
      'Products',
      siraj,
      [{ name: 'Code', key: true }, 'Notes'],
      [{ Code: 'P-1', Notes: 'old' }]
    )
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
    const notes = await db.from('data_columns').where({ table_id: table.id, name: 'Notes' }).first()
    await db.from('data_columns').where('id', notes.id).delete()
    await db.rawQuery(`ALTER TABLE data.t_${table.id} DROP COLUMN c_${notes.id}`)

    await browserContext.loginAs(siraj)
    const page = await visit(`/imports/${imp.id}`)
    await page.getByRole('button', { name: 'Run again' }).click()
    await page
      .getByRole('alert')
      .getByText('Notes no longer exists in Products; start a new import.')
      .waitFor()
    assert.isFalse(await page.getByText(OVERLAY).isVisible())
    await page.getByRole('heading', { name: /^Interrupted/ }).waitFor()
  })

  test('a Restore refused because the name is taken says so on the page', async ({
    client,
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Name'])
    const removed = await client
      .post(`/tables/${table.id}/remove`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    removed.assertStatus(200)
    await makeTable(purchasing, 'Suppliers', siraj, ['Name'])

    await browserContext.loginAs(siraj)
    const page = await visit('/trash')
    await page
      .getByRole('listitem', { name: 'Suppliers' })
      .getByRole('button', { name: 'Restore' })
      .click()
    await page
      .getByRole('alert')
      .getByText('Purchasing already has a table called Suppliers. Rename that one first.')
      .waitFor()
    assert.isFalse(await page.getByText(OVERLAY).isVisible())
  })
})
