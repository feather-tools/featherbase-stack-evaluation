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
   * Every todo, in list order (newest first), with the columns change 03
   * knew (later changes add more).
   */
  function snapshot() {
    return database.connection
      .from('todos')
      .select(
        'id',
        'title',
        'done',
        'created_at',
        'updated_at',
        'created_by_id',
        'last_changed_by_id',
        'priority'
      )
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
  }

  /**
   * The same, before the upgrade adds priority.
   */
  function snapshotBefore() {
    return database.connection
      .from('todos')
      .select(
        'id',
        'title',
        'done',
        'created_at',
        'updated_at',
        'created_by_id',
        'last_changed_by_id'
      )
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
  }

  test('Upgrade my list: every todo is still there with the same title, done state, creator and order, and each is normal', async ({
    assert,
  }) => {
    await fillAsChange02()
    const before = await snapshotBefore()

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

    assert.include(ran, `database/migrations/${CHANGE_03}`)
    assert.deepEqual(second, [])
    assert.deepEqual(await snapshot(), upgraded)
    assert.lengthOf(upgraded, 3)
  }).timeout(30_000)

  test('Upgrade a populated database: a failed run changes nothing and can be retried once the cause is fixed', async ({
    assert,
  }) => {
    await fillAsChange02()
    const before = await snapshotBefore()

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
    assert.include(await database.migrate(), `database/migrations/${CHANGE_03}`)
    assert.deepEqual(
      await snapshot(),
      before.map((todo) => ({ ...todo, priority: 'normal' }))
    )
  }).timeout(30_000)
})

const CHANGE_04 = '1790674077406_add_projects_and_versions'

test.group('Upgrades keep existing todos: projects', (group) => {
  let database: UpgradeDatabase

  group.each.setup(async () => {
    database = await UpgradeDatabase.create()
    await database.migrate()
    await database.rollBackTo(CHANGE_04)
    return () => database.destroy()
  })

  test('Put todos in projects: existing todos start without a project, and nothing else about them changes', async ({
    assert,
  }) => {
    const at = (minute: number) => new Date(Date.UTC(2026, 8, 1, 9, minute))
    await database.connection.table('todos').multiInsert([
      { title: 'Buy milk', done: true, priority: 'high', created_at: at(1), updated_at: at(5) },
      {
        title: 'x'.repeat(250),
        done: false,
        priority: 'normal',
        created_at: at(2),
        updated_at: at(2),
      },
    ])
    const before = await database.connection.from('todos').select('*').orderBy('id')

    assert.deepEqual(await database.migrate(), [
      `database/migrations/${CHANGE_04}`,
      `database/migrations/${CHANGE_06}`,
    ])
    assert.deepEqual(await database.migrate(), [])

    const after = await database.connection.from('todos').select('*').orderBy('id')
    assert.deepEqual(
      after,
      before.map((todo) => ({ ...todo, project_id: null, version: 1, idempotency_key: null }))
    )
    const projects = await database.connection.from('projects').select('*')
    assert.deepEqual(projects, [])
  }).timeout(30_000)
})

const CHANGE_06 = '1790682074129_create_project_stars_table'

test.group('Upgrades keep existing todos: stars', (group) => {
  let database: UpgradeDatabase

  group.each.setup(async () => {
    database = await UpgradeDatabase.create()
    await database.migrate()
    await database.rollBackTo(CHANGE_06)
    return () => database.destroy()
  })

  test('Adding stars keeps every user, project and todo exactly as it was, and nobody has starred anything', async ({
    assert,
  }) => {
    const at = (minute: number) => new Date(Date.UTC(2026, 8, 1, 9, minute))
    const [user] = await database.connection
      .table('users')
      .insert({ email: 'me@example.com', password: 'x', created_at: at(0), updated_at: at(0) })
      .returning('id')
    const [project] = await database.connection
      .table('projects')
      .insert({ title: 'Home', created_at: at(1), updated_at: at(1) })
      .returning('id')
    await database.connection.table('todos').multiInsert([
      {
        title: 'Buy milk',
        done: true,
        priority: 'high',
        project_id: project.id,
        created_by_id: user.id,
        last_changed_by_id: user.id,
        created_at: at(2),
        updated_at: at(3),
      },
      { title: 'Book dentist', done: false, priority: 'low', created_at: at(4), updated_at: at(4) },
    ])
    const snapshot = async () => ({
      users: await database.connection.from('users').select('*').orderBy('id'),
      projects: await database.connection.from('projects').select('*').orderBy('id'),
      todos: await database.connection.from('todos').select('*').orderBy('id'),
    })
    const before = await snapshot()

    assert.deepEqual(await database.migrate(), [`database/migrations/${CHANGE_06}`])
    assert.deepEqual(await database.migrate(), [])

    assert.deepEqual(await snapshot(), before)
    assert.deepEqual(await database.connection.from('project_stars').select('*'), [])
  }).timeout(30_000)
})
