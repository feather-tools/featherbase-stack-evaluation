import { Exception } from '@adonisjs/core/exceptions'

/**
 * Deleting a project that still has todos is refused; nothing changes.
 */
export default class ProjectNotEmptyException extends Exception {
  static status = 409
  static code = 'E_PROJECT_NOT_EMPTY'

  constructor(title: string) {
    super(`“${title}” still has todos. Move or delete them first.`)
  }
}
