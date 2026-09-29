import { errors as vineErrors } from '@vinejs/vine'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'

/**
 * ENGINEERING.md: error responses never expose internal details such as SQL
 * statements or stack traces. So, in every mode (development included):
 *
 * - server errors (5xx) answer a generic message: JSON for API and JSON
 *   clients, the kit's server-error page for pages. The details still go to
 *   the log through `report`.
 * - API client errors (4xx) answer { errors: [{ message, code }] }, the shape
 *   VineJS uses for validation errors (which keep VineJS's own rendering).
 */
export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * Never render stack traces or error internals in a response. The kit
   * turns this on outside production; the rule above says never.
   */
  protected debug = false

  /**
   * Always answer pages with the status pages below, so a page never shows a
   * raw error message.
   */
  protected renderStatusPages = true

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
    const status = statusOf(error)

    if (status >= 500 && wantsJson(ctx)) {
      return ctx.response.status(status).send({ errors: [{ message: 'Internal server error' }] })
    }

    if (isApiRequest(ctx) && status < 500 && !(error instanceof vineErrors.E_VALIDATION_ERROR)) {
      const { message, code } = error as { message: string; code?: string }
      const wording = isMalformedJson(error) ? MALFORMED_JSON : (MESSAGES[code ?? ''] ?? message)
      return ctx.response.status(status).send({ errors: [{ message: wording, code }] })
    }

    return super.handle(error, ctx)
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

/**
 * The HTTP status an error carries; errors without one (e.g. a failed
 * database query) are server errors.
 */
function statusOf(error: unknown) {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 ? status : 500
}

const MALFORMED_JSON = "The request body isn't valid JSON"

/**
 * The framework's own errors, worded for people.
 */
const MESSAGES: Record<string, string> = {
  E_INVALID_CREDENTIALS: 'The email or password is wrong',
  E_UNAUTHORIZED_ACCESS: 'Sign in first',
}

/**
 * The body parser rejects invalid JSON with the parser's own SyntaxError
 * (status 400), whose message describes the parser's internals.
 */
function isMalformedJson(error: unknown) {
  return (error as { name?: string })?.name === 'SyntaxError'
}

function isApiRequest(ctx: HttpContext) {
  return ctx.request.url().startsWith('/api/')
}

/**
 * API requests always get JSON; elsewhere, whoever asks for JSON rather
 * than a page (Inertia visits ask for HTML).
 */
function wantsJson(ctx: HttpContext) {
  return isApiRequest(ctx) || ctx.request.accepts(['html', 'json']) === 'json'
}
