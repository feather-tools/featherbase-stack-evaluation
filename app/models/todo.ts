import { DateTime } from 'luxon'
import { errors } from '@adonisjs/lucid'
import db from '@adonisjs/lucid/services/db'
import { TodoSchema } from '#database/schema'
import { titleProblem } from '#validators/title'
import User from '#models/user'
import Project from '#models/project'
import { belongsTo, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/**
 * The largest id the `increments` (Postgres integer) column can hold.
 */
export const LARGEST_ID = 2_147_483_647

export const TODO_FILTERS = ['all', 'open', 'done'] as const
export const PRIORITIES = ['low', 'normal', 'high'] as const
export type TodoFilter = (typeof TODO_FILTERS)[number]

export type TodoCounts = Record<TodoFilter, number>
export type Priority = (typeof PRIORITIES)[number]

/**
 * What a change may set; fields left out stay as they are.
 */
export type TodoChanges = {
  title?: string
  done?: boolean
  priority?: Priority
  projectId?: number | null
}

/**
 * The outcome of a change sent with a version: saved, gone, or the todo as
 * someone else left it.
 */
export type ChangeResult =
  { kind: 'saved'; todo: Todo } | { kind: 'missing' } | { kind: 'conflict'; current: Todo }

/**
 * Which todos a view shows: every todo, one project's, or those without a
 * project.
 */
export type ProjectScope = { kind: 'all' } | { kind: 'none' } | { kind: 'project'; id: number }

export function projectScope(value: string | undefined): ProjectScope {
  if (value === 'none') return { kind: 'none' }
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1) return { kind: 'all' }
  /**
   * An id beyond the column's range can't be a project: it shows nothing
   * (0 matches no row) rather than reaching Postgres as an error.
   */
  return { kind: 'project', id: id > LARGEST_ID ? 0 : id }
}

export default class Todo extends TodoSchema {
  /**
   * Who added the todo. Todos from before accounts have none.
   */
  @belongsTo(() => User, { foreignKey: 'createdById' })
  declare createdBy: BelongsTo<typeof User>

  /**
   * Who last added, renamed or completed the todo.
   */
  @belongsTo(() => User, { foreignKey: 'lastChangedById' })
  declare lastChangedBy: BelongsTo<typeof User>

  @belongsTo(() => Project)
  declare project: BelongsTo<typeof Project>

  /**
   * Narrow a query to one project, or to todos without one.
   */
  static inProject = scope((query, view: ProjectScope) => {
    if (view.kind === 'none') query.whereNull('project_id')
    if (view.kind === 'project') query.where('project_id', view.id)
  })

  /**
   * Narrow a query to one filter of the list.
   */
  static filteredBy = scope((query, filter: TodoFilter) => {
    if (filter === 'open') query.where('done', false)
    if (filter === 'done') query.where('done', true)
  })

  /**
   * Newest first. Renaming or completing a todo doesn't move it, so the
   * order uses created_at (with id as a tie-break), never updated_at.
   */
  static newestFirst = scope((query) => {
    query.orderBy('created_at', 'desc').orderBy('id', 'desc')
  })

  /**
   * The todo with this id, or Lucid's not-found error (a 404). An id outside
   * the column's range can't exist, so it is not found rather than sent to
   * Postgres, which would reject it as a server error.
   */
  static findByIdOrFail(id: number) {
    if (!Number.isSafeInteger(id) || id < 1 || id > LARGEST_ID) {
      throw new errors.E_ROW_NOT_FOUND(this)
    }
    return this.findOrFail(id)
  }

  /**
   * The todos a filter shows, newest first, with who created and last
   * changed each.
   */
  static list(filter: TodoFilter, view: ProjectScope = { kind: 'all' }) {
    return this.query()
      .withScopes((scopes) => {
        scopes.inProject(view)
        scopes.filteredBy(filter)
        scopes.newestFirst()
      })
      .preload('createdBy')
      .preload('lastChangedBy')
  }

  /**
   * Load who created and last changed this todo, for its JSON.
   */
  async withPeople() {
    const todo: Todo = this
    await todo.load((loader) => loader.load('createdBy').load('lastChangedBy'))
    return todo
  }

  /**
   * How many todos each filter holds in a view, from a single query.
   */
  static async counts(view: ProjectScope = { kind: 'all' }): Promise<TodoCounts> {
    const query = db.from('todos')
    if (view.kind === 'none') query.whereNull('project_id')
    if (view.kind === 'project') query.where('project_id', view.id)

    const row = await query
      .select(
        db.raw('count(*)::int as "all"'),
        db.raw('count(*) filter (where not done)::int as "open"'),
        db.raw('count(*) filter (where done)::int as "done"')
      )
      .firstOrFail()

    return { all: row.all, open: row.open, done: row.done }
  }

  /**
   * Add a todo once per idempotency key. A second add with the same key
   * (a retry after a lost reply) returns the todo the first one created
   * instead of adding another. INSERT … ON CONFLICT DO NOTHING makes this
   * safe when both arrive at the same moment.
   */
  static async addOnce(
    values: { title: string; priority: Priority; projectId: number | null; userId: number },
    idempotencyKey?: string
  ): Promise<{ todo: Todo; created: boolean }> {
    const now = DateTime.now().toSQL()
    const inserted = await db.rawQuery(
      `insert into todos
        (title, done, priority, project_id, created_by_id, last_changed_by_id, idempotency_key, version, created_at, updated_at)
       values (?, false, ?, ?, ?, ?, ?, 1, ?, ?)
       on conflict (idempotency_key) do nothing
       returning id`,
      [
        values.title,
        values.priority,
        values.projectId,
        values.userId,
        values.userId,
        idempotencyKey ?? null,
        now,
        now,
      ]
    )

    const [row] = inserted.rows as { id: number }[]
    if (row) return { todo: await this.findOrFail(row.id), created: true }

    const existing = await this.findByOrFail('idempotencyKey', idempotencyKey)
    return { todo: existing, created: false }
  }

  /**
   * Apply a change in one UPDATE that also bumps the version. With
   * `version`, the update only happens while the todo is still at that
   * version, so of two saves from the same starting point only the first
   * wins; the other gets the todo as it is now.
   */
  static async change(
    id: number,
    changes: TodoChanges,
    { userId, version }: { userId: number; version?: number }
  ): Promise<ChangeResult> {
    const columns: Record<string, unknown> = {
      last_changed_by_id: userId,
      updated_at: DateTime.now().toSQL(),
      version: db.raw('version + 1'),
    }
    if (changes.title !== undefined) columns.title = changes.title
    if (changes.done !== undefined) columns.done = changes.done
    if (changes.priority !== undefined) columns.priority = changes.priority
    if (changes.projectId !== undefined) columns.project_id = changes.projectId

    const query = db.from('todos').where('id', id)
    if (version !== undefined) query.where('version', version)
    const updated = await query.update(columns)

    const todo = await this.find(id)
    if (!todo) return { kind: 'missing' }
    if (Number(updated) === 0 || (Array.isArray(updated) && updated.length === 0)) {
      return { kind: 'conflict', current: todo }
    }
    return { kind: 'saved', todo }
  }

  /**
   * Moves the todos to a project (or to none), in one transaction: all of
   * them move, or, if any doesn't exist, none do. Only the project changes;
   * each gets its version bumped and the mover as last changed by.
   * Answers the moved todos, or null if any was missing.
   */
  static async moveMany(ids: number[], projectId: number | null, userId: number) {
    return db.transaction(async (trx) => {
      const updated = await trx
        .from('todos')
        .whereIn('id', ids)
        .update({
          project_id: projectId,
          last_changed_by_id: userId,
          updated_at: DateTime.now().toSQL(),
          version: trx.raw('version + 1'),
        })
      if (Number(Array.isArray(updated) ? updated.length : updated) !== ids.length) {
        await trx.rollback()
        return null
      }
      return this.query({ client: trx })
        .whereIn('id', ids)
        .withScopes((scopes) => scopes.newestFirst())
        .preload('createdBy')
        .preload('lastChangedBy')
    })
  }

  /**
   * Todos whose stored titles break the title rules (from before the rules
   * existed), newest first. They are listed for people to fix, never
   * changed silently. The database narrows the candidates (more than 200
   * code points, a line break, or blank); the exact count is in characters.
   */
  static async titlesToFix() {
    const candidates = await this.query()
      .where((query) => {
        query
          .whereRaw('char_length(btrim(title)) > ?', [200])
          .orWhereRaw('title ~ ?', ['[\n\r\u2028\u2029\u0085\u000B\u000C]'])
          .orWhereRaw("btrim(title) = ''")
      })
      .withScopes((scopes) => scopes.newestFirst())
      .preload('createdBy')
      .preload('lastChangedBy')
    return candidates.filter((todo) => titleProblem(todo.title) !== null)
  }
}
