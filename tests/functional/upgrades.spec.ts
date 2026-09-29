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

    assert.include(await database.migrate(), `database/migrations/${CHANGE_02}`)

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

const CHANGE_03 = '1790673067295_add_priority_to_todos'

test.group('Upgrades keep existing todos: priority', (group) => {
  let database: UpgradeDatabase

  group.each.setup(async () => {
    database = await UpgradeDatabase.create()
    await database.migrate()
    await database.rollBackTo(CHANGE_03)
    return () => database.destroy()
  })

  /**
   * A list as change 02 stored it: two people, todos with and without a
   * creator, some done.
   */
  async function fillAsChange02() {
    const at = (minute: number) => new Date(Date.UTC(2026, 8, 1, 9, minute))
    const [me, sam] = await database.connection
      .table('users')
      .multiInsert([
        { email: 'me@example.com', password: 'hash', created_at: at(0), updated_at: at(0) },
        { email: 'sam@example.com', password: 'hash', created_at: at(0), updated_at: at(0) },
      ])
      .returning('id')
    await database.connection.table('todos').multiInsert([
      { title: 'From before accounts', done: true, created_at: at(1), updated_at: at(9) },
      {
        title: 'Buy milk',
        done: false,
        created_at: at(2),
        updated_at: at(8),
        created_by_id: me.id,
        last_changed_by_id: sam.id,
      },
      {
        title: 'Walk the dog',
        done: true,
        created_at: at(3),
        updated_at: at(3),
        created_by_id: sam.id,
        last_changed_by_id: sam.id,
      },
    ])
  }

  /**
   * Every todo, in list order (newest first), with every stored column.
   */
  function snapshot() {
    return database.connection
      .from('todos')
      .select('*')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
  }

  test('Upgrade my list: every todo is still there with the same title, done state, creator and order, and each is normal', async ({
    assert,
  }) => {
    await fillAsChange02()
    const before = await snapshot()

    await database.migrate()

    const after = await snapshot()
    assert.deepEqual(
      after,
      before.map((todo) => ({ ...todo, priority: 'normal' }))
    )
    assert.deepEqual(
      after.map((todo) => todo.title),
      ['Walk the dog', 'Buy milk', 'From before accounts']
    )
  }).timeout(30_000)

  test('Upgrade a populated database: every todo is kept, and the second run changes nothing', async ({
    assert,
  }) => {
    await fillAsChange02()
    const ran = await database.migrate()
    const upgraded = await snapshot()

    const second = await database.migrate()

    assert.deepEqual(ran, [`database/migrations/${CHANGE_03}`])
    assert.deepEqual(second, [])
    assert.deepEqual(await snapshot(), upgraded)
    assert.lengthOf(upgraded, 3)
  }).timeout(30_000)

  test('Upgrade a populated database: a failed run changes nothing and can be retried once the cause is fixed', async ({
    assert,
  }) => {
    await fillAsChange02()
    const before = await snapshot()

    /**
     * The cause: something already occupies the column the upgrade adds.
     */
    await database.connection.rawQuery('ALTER TABLE todos ADD COLUMN priority integer')
    await assert.rejects(() => database.migrate())

    const afterFailure = await snapshot()
    assert.deepEqual(
      afterFailure,
      before.map((todo) => ({ ...todo, priority: null }))
    )

    await database.connection.rawQuery('ALTER TABLE todos DROP COLUMN priority')
    assert.deepEqual(await database.migrate(), [`database/migrations/${CHANGE_03}`])
    assert.deepEqual(
      await snapshot(),
      before.map((todo) => ({ ...todo, priority: 'normal' }))
    )
  }).timeout(30_000)
})
