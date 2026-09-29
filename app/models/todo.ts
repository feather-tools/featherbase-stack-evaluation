import db from '@adonisjs/lucid/services/db'
import { TodoSchema } from '#database/schema'
import { scope } from '@adonisjs/lucid/orm'

export const TODO_FILTERS = ['all', 'open', 'done'] as const
export type TodoFilter = (typeof TODO_FILTERS)[number]

export type TodoCounts = Record<TodoFilter, number>

export default class Todo extends TodoSchema {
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
   * The todos a filter shows, newest first.
   */
  static list(filter: TodoFilter) {
    return this.query().withScopes((scopes) => {
      scopes.filteredBy(filter)
      scopes.newestFirst()
    })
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
