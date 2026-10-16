import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Adapted from the official AdonisJS API starter kit, which applies it to
 * every request. Here it applies to /api/* only (the Todos page stays an
 * Inertia page). It runs as server middleware, before shield's CSRF check,
 * so every API error (CSRF, validation, missing record) is answered with
 * JSON, even when a client such as curl sends no Accept header.
 */
export default class ForceJsonResponseMiddleware {
  handle(ctx: HttpContext, next: NextFn) {
    if (ctx.request.url().startsWith('/api/')) {
      ctx.request.request.headers.accept = 'application/json'
    }
    return next()
  }
}
