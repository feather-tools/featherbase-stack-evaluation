/**
 * Foundation: route parameters. Every :id is a number, so a malformed id is
 * a 404 and never reaches the database (it was a 500 before the matcher).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { makeUser } from '#tests/support/people'

test.group('Routes', (group) => {
  group.each.setup(resetState)

  test('a malformed id is a 404', async ({ client }) => {
    const siraj = await makeUser('Siraj')
    for (const path of ['/imports/abc', '/tables/1.5', '/modules/x/import']) {
      const response = await client.get(path).header('accept', 'application/json').loginAs(siraj)
      response.assertStatus(404)
    }
  })
})
