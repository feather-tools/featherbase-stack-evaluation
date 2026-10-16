import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { operations } from '#contract/operations'
import { SERVER_ERROR_BODY, successViolation } from '#contract/enforce'

/**
 * Request bodies the contract describes are JSON objects. The body parser
 * accepts an array too, which the validators would read as an object of
 * indices, so it is refused here, before anything runs.
 */
const NOT_AN_OBJECT = { errors: [{ message: 'The request body must be a JSON object' }] }

/**
 * The contract is enforced on the way in (bodies must be objects; the
 * validators check the rest) and on the way out: a response of an /api operation
 * that doesn't match the contract's schema for its status becomes a server
 * error rather than bad data. (Error responses are checked in the
 * exception handler, which builds them.)
 */
export default class EnforceContractMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const operation = ctx.route?.name ? operations[ctx.route.name] : undefined
    if (operation?.body && Array.isArray(ctx.request.body())) {
      return ctx.response.status(400).send(NOT_AN_OBJECT)
    }

    await next()

    const status = ctx.response.getStatus()
    const problem = await successViolation(ctx.route?.name, status, ctx.response.getBody())
    if (problem) {
      ctx.logger.error(
        { route: ctx.route?.name, status },
        `Response breaks the API contract: ${problem}`
      )
      ctx.response.status(500).send(SERVER_ERROR_BODY)
    }
  }
}
