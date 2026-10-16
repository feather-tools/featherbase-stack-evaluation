import app from '@adonisjs/core/services/app'
import { DatabaseError } from 'pg'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = !app.inProduction

  /**
   * Status pages are used to display a custom HTML pages for certain error
   * codes. You might want to enable them in production only, but feel
   * free to enable them in development as well.
   */
  protected renderStatusPages = app.inProduction

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    '404': (_, { inertia }) => inertia.render('errors/not_found', {}),
    '500..599': (_, { inertia }) => inertia.render('errors/server_error', {}),
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    if (error instanceof DatabaseError) return this.renderDatabaseError(ctx)
    return super.handle(error, ctx)
  }

  /**
   * A database error never reaches people as it is: its message holds SQL and
   * parameters, and debug pages show file paths (F4). People get a plain
   * message; `report` still logs the whole error.
   */
  private renderDatabaseError(ctx: HttpContext) {
    const message = 'Something went wrong. Nothing was saved.'
    ctx.response.status(500)
    if (ctx.request.accepts(['html', 'json']) === 'json' || !('inertia' in ctx)) {
      return ctx.response.send({ message })
    }
    return ctx.inertia.render('errors/server_error', {})
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
