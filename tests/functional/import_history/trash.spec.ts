/**
 * Not a scenario of its own: the trash an undone import sends its table
 * to ("Undo a new table"), and where a removed table comes back from.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'

test.group('Trash', (group) => {
  group.each.setup(resetState)

  test('a removed table is listed in its owner’s trash and comes back', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const sam = await makeUser('Sam')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Name'], [{ Name: 'Acme' }])
    await grantTable(sam, table.id, 'editor')
    const removed = await client
      .post(`/tables/${table.id}/remove`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    removed.assertStatus(200)
    const mine = await client.get('/trash').withInertia().loginAs(siraj)
    assert.deepEqual(
      mine.inertiaProps.tables.map((t: any) => t.name),
      ['Suppliers']
    )
    const others = await client.get('/trash').withInertia().loginAs(sam)
    assert.deepEqual(others.inertiaProps.tables, [])
    const refused = await client
      .post(`/tables/${table.id}/restore`)
      .accept('json')
      .withCsrfToken()
      .loginAs(sam)
    refused.assertStatus(403)
    const restored = await client
      .post(`/tables/${table.id}/restore`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    restored.assertStatus(200)
    const row = await db.from('data_tables').where('id', table.id).first()
    assert.isNull(row.deleted_at)
  })

  test('a table whose name was taken while it was in the trash stays there', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(purchasing, 'Suppliers', siraj, ['Name'])
    await client.post(`/tables/${table.id}/remove`).accept('json').withCsrfToken().loginAs(siraj)
    await makeTable(purchasing, 'Suppliers', siraj, ['Name'])
    const response = await client
      .post(`/tables/${table.id}/restore`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(409)
    assert.equal(
      response.body().message,
      'Purchasing already has a table called Suppliers. Rename that one first.'
    )
  })
})
