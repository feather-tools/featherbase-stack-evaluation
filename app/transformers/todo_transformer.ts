import type Todo from '#models/todo'
import type User from '#models/user'
import type { DateTime } from 'luxon'
import type { TodoJson, UserJson } from '#contract/schemas'
import { titleProblem } from '#validators/title'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * Who a todo names: an account's id and email, or null when unknown (todos
 * from before accounts).
 */
function person(user: User | null | undefined): UserJson | null {
  return user ? { id: user.id, email: user.email } : null
}

function iso(value: DateTime) {
  return value.toISO()!
}

/**
 * A todo as the API shows it. Typed by the contract's Todo, so changing the
 * contract breaks this file's type check, and the browser's.
 */
export default class TodoTransformer extends BaseTransformer<Todo> {
  toObject(): TodoJson {
    const todo = this.resource
    return {
      id: todo.id,
      title: todo.title,
      done: todo.done,
      priority: todo.priority,
      createdAt: iso(todo.createdAt),
      updatedAt: iso(todo.updatedAt),
      createdBy: person(todo.createdBy),
      lastChangedBy: person(todo.lastChangedBy),
      projectId: todo.projectId,
      version: todo.version,
      titleProblem: titleProblem(todo.title),
    }
  }
}
