/**
 * Who can import (tasks.md 7.1).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { grantTable, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { BROWSER, existingDraft, review, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

async function products() {
  const siraj = await makeUser('Siraj')
  const sam = await makeUser('Sam')
  const purchasing = await makeModule('Purchasing')
  const { table } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [{ name: 'Code', key: true }, 'Name', { name: 'Price', type: 'number' }],
    [{ Code: 'P-101', Name: 'Widget', Price: '100' }]
  )
  return { siraj, sam, purchasing, table }
}

const priceList = buildSheet([
  ['Code', 'Name', 'Price', 'Notes'],
  ['P-101', 'Widget', 120, 'Fragile'],
])

test.group('Who can import', (group) => {
  group.each.setup(resetState)

  test('View only', async ({ client, assert }) => {
    const { sam, purchasing, table } = await products()
    await grantTable(sam, table.id, 'viewer')
    const uploaded = await upload(client, sam, 'prices.xlsx', priceList)
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const reviewed = await review(client, sam, draft, 'destination')
    assert.deepEqual(reviewed.candidates, [])
    const search = await client.get('/imports/tables').qs({ q: 'prod' }).loginAs(sam)
    assert.deepEqual(search.body().tables, [])
    const forced = await review(
      client,
      sam,
      { ...draft, destination: { kind: 'existing', tableId: table.id } },
      'destination'
    )
    assert.include(forced.blockers, 'You can’t add or edit records in that table.')
  })

  test("Can't change columns", async ({ client, assert }) => {
    const { sam, purchasing, table } = await products()
    await grantTable(sam, table.id, 'editor')
    const draft = await existingDraft(
      client,
      sam,
      purchasing.id,
      table.id,
      'prices.xlsx',
      priceList,
      {
        columns: { 4: { mapTo: 'add' } },
      }
    )
    const reviewed = await review(client, sam, draft, 'columns')
    assert.isFalse(reviewed.table!.canAddColumns)
    const notes = reviewed.columns!.find((c) => c.header === 'Notes')!
    assert.equal(notes.mapTo, 'skip')
  })

  test("Can't create tables", async ({ client, assert }) => {
    const { sam, purchasing } = await products()
    const uploaded = await upload(client, sam, 'suppliers.xlsx', buildSheet([['Name'], ['Acme']]))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const reviewed = await review(client, sam, draft, 'destination')
    assert.isFalse(reviewed.modules.find((m) => m.id === purchasing.id)!.canCreateTables)
    assert.include(reviewed.blockers, 'You can’t create tables in Purchasing.')
  })

  test('Edit but not add', async ({ client, assert }) => {
    const { sam, purchasing, table } = await products()
    await grantTable(sam, table.id, { canView: true, canEdit: true })
    const draft = await existingDraft(
      client,
      sam,
      purchasing.id,
      table.id,
      'prices.xlsx',
      priceList
    )
    const reviewed = await review(client, sam, draft, 'columns')
    assert.deepEqual(reviewed.modes!.offered, ['update'])
    assert.equal(reviewed.modes!.mode, 'update')
    const asked = await review(client, sam, { ...draft, mode: 'add' }, 'columns')
    assert.equal(asked.modes!.mode, 'update')
  })

  test('No right to edit', async ({ client, assert }) => {
    const { sam, purchasing, table } = await products()
    await grantTable(sam, table.id, { canView: true, canAdd: true })
    const draft = await existingDraft(
      client,
      sam,
      purchasing.id,
      table.id,
      'prices.xlsx',
      priceList
    )
    const reviewed = await review(client, sam, draft, 'columns')
    assert.deepEqual(reviewed.modes!.offered, ['add'])
    assert.equal(reviewed.modes!.mode, 'add')
  })
})
