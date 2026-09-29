import Todo from '#models/todo'
import { errors } from '@adonisjs/lucid'
import { ProjectSchema } from '#database/schema'
import { hasMany, scope } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

const LARGEST_ID = 2_147_483_647

export default class Project extends ProjectSchema {
  @hasMany(() => Todo)
  declare todos: HasMany<typeof Todo>

  /**
   * The project with this id, or Lucid's not-found error (a 404), also for
   * ids outside the column's range.
   */
  static findByIdOrFail(id: number) {
    if (!Number.isSafeInteger(id) || id < 1 || id > LARGEST_ID) {
      throw new errors.E_ROW_NOT_FOUND(this)
    }
    return this.findOrFail(id)
  }

  /**
   * How many todos each project has: all, open and done.
   */
  static withCounts = scope((query: ModelQueryBuilderContract<typeof Project>) => {
    query
      .withCount('todos')
      .withCount('todos', (todos) => todos.where('done', false).as('open_count'))
      .withCount('todos', (todos) => todos.where('done', true).as('done_count'))
  })

  /**
   * Every project, by title, each with its counts.
   */
  static listWithCounts() {
    return this.query()
      .withScopes((scopes) => scopes.withCounts())
      .orderByRaw('lower(title) asc')
      .orderBy('id', 'asc')
  }

  /**
   * The projects a person starred, in the order they starred them (the top
   * bar's tabs, change 06), each with its counts.
   */
  static starredBy(userId: number) {
    return this.query()
      .select('projects.*')
      .withScopes((scopes) => scopes.withCounts())
      .join('project_stars', 'project_stars.project_id', 'projects.id')
      .where('project_stars.user_id', userId)
      .orderBy('project_stars.created_at', 'asc')
      .orderBy('projects.id', 'asc')
  }

  /**
   * One project with its counts loaded.
   */
  static findWithCounts(id: number) {
    return this.query()
      .withScopes((scopes) => scopes.withCounts())
      .where('id', id)
      .firstOrFail()
  }
}
