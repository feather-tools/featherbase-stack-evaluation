import { errors, type HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Keeps the starter kit's sign-up, sign-in and sign-out routes registered
 * (so the kit's pages and controllers keep type checking) but unreachable:
 * they answer exactly like a URL that doesn't exist. Change 01 has no
 * accounts; change 02 (Users) removes this middleware from those routes.
 */
export default class AccountsDisabledMiddleware {
  handle(ctx: HttpContext, _next: NextFn) {
    throw new errors.E_ROUTE_NOT_FOUND([ctx.request.method(), ctx.request.url()])
  }
}
