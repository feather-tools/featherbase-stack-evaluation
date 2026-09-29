import type Todo from '#models/todo'
import type User from '#models/user'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * Who a todo names: an account's id and email, or null when unknown (todos
 * from before accounts).
 */
function person(user: User | null | undefined) {
  return user ? { id: user.id, email: user.email } : null
}

export default class TodoTransformer extends BaseTransformer<Todo> {
  toObject() {
    return {
      ...this.pick(this.resource, ['id', 'title', 'done', 'createdAt', 'updatedAt']),
      createdBy: person(this.resource.createdBy),
      lastChangedBy: person(this.resource.lastChangedBy),
    }
  }
}
