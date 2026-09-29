import app from '@adonisjs/core/services/app'
import { errors as vineErrors } from '@vinejs/vine'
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
    if (ctx.request.url().startsWith('/api/') && this.#isClientError(error)) {
      return ctx.response.status(error.status).send({
        errors: [{ message: error.message, code: error.code }],
      })
    }
    return super.handle(error, ctx)
  }

  /**
   * API client errors (bad CSRF token, missing todo, malformed JSON, …) are
   * answered as { errors: [{ message, code }] }, the same shape VineJS uses
   * for validation errors, without debug frames. Shield would otherwise
   * redirect on a bad CSRF token. Validation errors and 5xx errors keep the
   * framework's own handling.
   */
  #isClientError(error: unknown): error is { status: number; message: string; code?: string } {
    if (error instanceof vineErrors.E_VALIDATION_ERROR) return false
    const status = (error as { status?: unknown })?.status
    return typeof status === 'number' && status >= 400 && status < 500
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
