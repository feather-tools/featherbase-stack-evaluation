/**
 * H1 (VERIFY-3, V6): pressing Import after losing a right refuses with that
 * right, never quietly changing the plan the preview showed.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { existingDraft, review } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

async function products() {
  const siraj = await makeUser('Siraj')
  const ed = await makeUser('Ed')
  const purchasing = await makeModule('Purchasing')
  const { table } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [{ name: 'Code', key: true }, 'Name'],
    [{ Code: 'P-1', Name: 'Bolt' }]
  )
  return { ed, purchasing, table }
}

const file = buildSheet([
  ['Code', 'Name', 'City'],
  ['P-1', 'Bolt 2', 'Chennai'],
])

function press(client: any, user: any, draft: any) {
  return client.post('/imports').accept('json').json({ draft }).withCsrfToken().loginAs(user)
}

test.group('Rights at Import (H1)', (group) => {
  group.each.setup(resetState)

  test('H1: Import after losing the edit right is refused, not run as Add', async ({
    client,
    assert,
  }) => {
    const { ed, purchasing, table } = await products()
    await grantTable(ed, table.id, 'editor')
    const draft = await existingDraft(client, ed, purchasing.id, table.id, 'prices.xlsx', file, {
      mode: 'update',
    })
    const { preview } = await review(client, ed, draft, 'preview')
    assert.equal(preview!.headline, '1 will be updated')
    await db
      .from('table_grants')
      .where({ table_id: table.id, user_id: ed.id })
      .update({ can_edit: false })
    const response = await press(client, ed, draft)
    response.assertStatus(422)
    assert.equal(response.body().message, 'You can’t edit records in Products.')
    assert.lengthOf(await db.from('imports'), 0)
  })

  test('H1: an add-only person asking to update is refused', async ({ client, assert }) => {
    const { ed, purchasing, table } = await products()
    await grantTable(ed, table.id, { canView: true, canAdd: true })
    const draft = await existingDraft(client, ed, purchasing.id, table.id, 'prices.xlsx', file, {
      mode: 'update',
    })
    const response = await press(client, ed, draft)
    response.assertStatus(422)
    assert.equal(response.body().message, 'You can’t edit records in Products.')
  })

  test('H1: Import after losing the column right is refused, not skipping the column', async ({
    client,
    assert,
  }) => {
    const { ed, purchasing, table } = await products()
    await grantTable(ed, table.id, 'column_changer')
    const draft = await existingDraft(client, ed, purchasing.id, table.id, 'prices.xlsx', file, {
      mode: 'update',
      columns: { 3: { mapTo: 'add' } },
    })
    const reviewed = await review(client, ed, draft, 'columns')
    assert.equal(reviewed.columns![2].mapTo, 'add')
    await db
      .from('table_grants')
      .where({ table_id: table.id, user_id: ed.id })
      .update({ can_change_columns: false })
    const response = await press(client, ed, draft)
    response.assertStatus(422)
    assert.equal(response.body().message, 'You can’t change the columns of Products.')
    assert.lengthOf(await db.from('imports'), 0)
  })
})
