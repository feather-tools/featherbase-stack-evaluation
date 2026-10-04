/**
 * Review the columns of a new table: the display column (final spec).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, review, start, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

async function draftFor(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(
    client,
    siraj,
    'suppliers.xlsx',
    buildSheet([
      ['Code', 'Rating', 'Name', 'City'],
      ['S-1', 4, 'Acme', 'Chennai'],
      ['S-2', 5, 'Kovai', 'Coimbatore'],
    ])
  )
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId: purchasing.id,
    browser: BROWSER,
    columns: { 1: { key: true } },
  }
  return { siraj, draft }
}

async function displayOf(tableId: number) {
  const table = await db.from('data_tables').where('id', tableId).first()
  const column = await db.from('data_columns').where('id', table.display_column_id).first()
  return column.name
}

test.group('Review the columns of a new table: the display column', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('The display column is chosen', async ({ client, assert }) => {
    const { siraj, draft } = await draftFor(client)
    const reviewed = await review(client, siraj, draft, 'columns')
    assert.equal(reviewed.displayColumn, 3)
    const imp = await finished(await start(client, siraj, draft))
    assert.equal(await displayOf(imp.tableId!), 'Name')
  })

  test('I choose another display column', async ({ client, assert }) => {
    const { siraj, draft } = await draftFor(client)
    const chosen = { ...draft, displayColumn: 4 }
    const reviewed = await review(client, siraj, chosen, 'columns')
    assert.equal(reviewed.displayColumn, 4)
    const imp = await finished(await start(client, siraj, chosen))
    assert.equal(await displayOf(imp.tableId!), 'City')
  })
})
