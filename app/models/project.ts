import Todo from '#models/todo'
import { errors } from '@adonisjs/lucid'
import { ProjectSchema } from '#database/schema'
import { hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'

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
   * Every project, by title, each with how many todos it has.
   */
  static listWithCounts() {
    return this.query().withCount('todos').orderByRaw('lower(title) asc').orderBy('id', 'asc')
  }
}
