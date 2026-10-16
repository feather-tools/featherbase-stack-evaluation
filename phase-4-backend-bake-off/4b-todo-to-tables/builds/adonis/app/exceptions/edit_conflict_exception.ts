import { Exception } from '@adonisjs/core/exceptions'
import type { TodoJson } from '#contract/schemas'

/**
 * A change sent with a version the todo has moved past: someone else saved
 * first. Nothing was saved; `current` is the todo as it is now, so the
 * client can show it next to its own text.
 */
export default class EditConflictException extends Exception {
  static status = 409
  static code = 'E_EDIT_CONFLICT'

  constructor(readonly current: TodoJson) {
    super('Someone else changed this todo after you opened it. Nothing was saved.')
  }
}
