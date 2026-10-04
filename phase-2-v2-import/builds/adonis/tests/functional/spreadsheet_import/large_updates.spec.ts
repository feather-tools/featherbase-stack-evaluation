/**
 * Import the rows: a large update needs typing (tasks.md 5.4). The browser
 * side is in tests/browser/spreadsheet_import/large_updates.spec.ts.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { productsAndPrices } from '#tests/support/products'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, review } from '#tests/support/api_import'

test.group('Import the rows: large updates', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('A large update needs typing', async ({ client, assert }) => {
    const { siraj, purchasing, table, file } = await productsAndPrices(1200)
    const draft = await existingDraft(client, siraj, purchasing.id, table.id, 'prices.xlsx', file)
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '1,200 will be updated')
    assert.equal(preview!.confirmUpdates, 1200)

    const refused = await client
      .post('/imports')
      .accept('json')
      .json({ draft })
      .withCsrfToken()
      .loginAs(siraj)
    refused.assertStatus(422)
    assert.equal(refused.body().message, 'Type 1200 to update 1,200 rows.')
    const wrong = await client
      .post('/imports')
      .accept('json')
      .json({ draft, confirmUpdates: '1100' })
      .withCsrfToken()
      .loginAs(siraj)
    wrong.assertStatus(422)

    const started = await client
      .post('/imports')
      .accept('json')
      .json({ draft, confirmUpdates: '1200' })
      .withCsrfToken()
      .loginAs(siraj)
    started.assertStatus(200)
    const imp = await finished(started.body().importId, 60_000)
    assert.equal(imp.updated, 1200)
  })

  test('A smaller update needs no typing', async ({ client, assert }) => {
    const { siraj, purchasing, table, file } = await productsAndPrices(1000)
    const draft = await existingDraft(client, siraj, purchasing.id, table.id, 'prices.xlsx', file)
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.headline, '1,000 will be updated')
    assert.isUndefined(preview!.confirmUpdates)
    const started = await client
      .post('/imports')
      .accept('json')
      .json({ draft })
      .withCsrfToken()
      .loginAs(siraj)
    started.assertStatus(200)
    const imp = await finished(started.body().importId, 60_000)
    assert.equal(imp.updated, 1000)
  })
})
