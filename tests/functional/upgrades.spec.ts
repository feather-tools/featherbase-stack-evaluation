import { test } from '@japa/runner'
import { UpgradeDatabase } from '#tests/support/upgrade_database'

/**
 * Upgrading a database that already holds todos, with the app's own
 * migrations, in a throwaway database of its own. Each test rolls the
 * database back to before a change, fills it the way the earlier version of
 * the app stored todos, then migrates forward as `node ace migration:run`
 * does.
 */

const CHANGE_02 = '1790671380172_add_attribution_to_todos'

test.group('Upgrades keep existing todos', (group) => {
  let database: UpgradeDatabase

  group.each.setup(async () => {
    database = await UpgradeDatabase.create()
    await database.migrate()
    return () => database.destroy()
  })

  test('Todos from before accounts: after the upgrade each keeps its title and done state and has no creator', async ({
    assert,
  }) => {
    await database.rollBackTo(CHANGE_02)
    const at = (minute: number) => new Date(Date.UTC(2026, 8, 1, 9, minute))
    await database.connection.table('todos').multiInsert([
      { title: 'Buy milk', done: true, created_at: at(0), updated_at: at(5) },
      { title: 'Walk the dog', done: false, created_at: at(1), updated_at: at(1) },
    ])

    assert.deepEqual(await database.migrate(), [`database/migrations/${CHANGE_02}`])

    const rows = await database.connection
      .from('todos')
      .select('title', 'done', 'created_at', 'updated_at', 'created_by_id', 'last_changed_by_id')
      .orderBy('created_at', 'desc')
    assert.deepEqual(rows, [
      {
        title: 'Walk the dog',
        done: false,
        created_at: at(1),
        updated_at: at(1),
        created_by_id: null,
        last_changed_by_id: null,
      },
      {
        title: 'Buy milk',
        done: true,
        created_at: at(0),
        updated_at: at(5),
        created_by_id: null,
        last_changed_by_id: null,
      },
    ])
  }).timeout(30_000)
})
