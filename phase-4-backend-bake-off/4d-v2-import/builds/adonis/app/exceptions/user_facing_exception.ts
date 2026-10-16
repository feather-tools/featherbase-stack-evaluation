import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * An error whose message is written for people (the spec's exact wording).
 * It handles itself: JSON requests get `{ message }` with its status, in
 * every environment, so the page can show the message as it is.
 */
export class UserFacingException extends Exception {
  async handle(error: this, ctx: HttpContext) {
    ctx.response.status(error.status).send({ message: error.message, code: error.code })
  }
}
