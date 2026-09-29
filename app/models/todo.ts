import { errors } from '@adonisjs/lucid'
import db from '@adonisjs/lucid/services/db'
import { TodoSchema } from '#database/schema'
import User from '#models/user'
import { belongsTo, scope } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'

/**
 * The largest id the `increments` (Postgres integer) column can hold.
 */
const LARGEST_ID = 2_147_483_647

export const TODO_FILTERS = ['all', 'open', 'done'] as const
export const PRIORITIES = ['low', 'normal', 'high'] as const
export type TodoFilter = (typeof TODO_FILTERS)[number]

export type TodoCounts = Record<TodoFilter, number>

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
  static list(filter: TodoFilter) {
    return this.query()
      .withScopes((scopes) => {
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
   * How many todos each filter holds, from a single query.
   */
  static async counts(): Promise<TodoCounts> {
    const row = await db
      .from('todos')
      .select(
        db.raw('count(*)::int as "all"'),
        db.raw('count(*) filter (where not done)::int as "open"'),
        db.raw('count(*) filter (where done)::int as "done"')
      )
      .firstOrFail()

    return { all: row.all, open: row.open, done: row.done }
  }
}
