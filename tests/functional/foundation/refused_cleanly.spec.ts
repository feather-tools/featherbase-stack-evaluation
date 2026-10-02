/**
 * Requests the UI never sends are refused with a message, never a 500 that
 * shows the code (G3, G5 of checkpoint 2).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

test.group('Refused cleanly', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("G3: Make Long text on a column that isn't Text is refused", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      { name: 'Rating', type: 'whole_number' },
    ])
    const response = await client
      .post(`/tables/${table.id}/rows-to-fix/fix`)
      .accept('json')
      .json({ kind: 'make_long_text', columnId: shape.columns[0].id })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(422)
    assert.equal(response.body().message, 'Only a Text column can become Long text.')
    assert.notProperty(response.body(), 'frames')
  })

  test('G3: starting the same upload twice is refused', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet([['Name'], ['Acme']]))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const send = () =>
      client.post('/imports').accept('json').json({ draft }).withCsrfToken().loginAs(siraj)
    const first = await send()
    first.assertStatus(200)
    await finished(first.body().importId)
    const second = await send()
    second.assertStatus(404)
    assert.equal(second.body().message, 'This upload has expired. Upload the file again.')
    const imports = await db.from('imports').count('* as n')
    assert.equal(Number(imports[0].n), 1)
  })
})
