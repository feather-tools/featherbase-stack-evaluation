import { errors as vineErrors } from '@vinejs/vine'
import type { SchemaTypes } from '@vinejs/vine/types'
import { SERVER_ERROR_BODY, conforms } from '#contract/enforce'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'
import EditConflictException from '#exceptions/edit_conflict_exception'
import {
  clientErrorSchema,
  conflictErrorSchema,
  serverErrorSchema,
  unavailableErrorSchema,
  validationErrorSchema,
} from '#contract/schemas'

/**
 * ENGINEERING.md: error responses never expose internal details such as SQL
 * statements or stack traces. So, in every mode (development included):
 *
 * - server errors (5xx) answer a generic message: JSON for API and JSON
 *   clients, the kit's server-error page for pages. The details still go to
 *   the log through `report`.
 * - API validation errors (422) answer VineJS's { errors: [{ message, rule,
 *   field }] }; other API client errors { errors: [{ message, code }] }.
 * - Every API error body is checked against the contract's error schemas
 *   (change 03) before it is sent.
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
    if (isApiRequest(ctx)) {
      const { status, body, schema } = apiError(error)
      if (await conforms(schema, body)) return ctx.response.status(status).send(body)

      ctx.logger.error({ status }, 'Error response breaks the API contract')
      return ctx.response.status(500).send(SERVER_ERROR_BODY)
    }

    if (statusOf(error) >= 500 && wantsJson(ctx)) {
      const { status, body } = apiError(error)
      return ctx.response.status(status).send(body)
    }

    /**
     * A page asked for while the database is unavailable says so (change
     * 04: an unavailable database is never hidden), with a way to load the
     * same page again, instead of the generic server-error page.
     */
    if (isDatabaseUnavailable(error)) {
      const page = await ctx.inertia.render('errors/database_unavailable', {
        retryUrl: ctx.request.url(true),
      })
      return ctx.response.status(503).send(page)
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

const MALFORMED_JSON = "The request body isn't valid JSON"

/**
 * The framework's own errors, worded for people.
 */
const MESSAGES: Record<string, string> = {
  E_INVALID_CREDENTIALS: 'The email or password is wrong',
  E_UNAUTHORIZED_ACCESS: 'Sign in first',
}

/**
 * An API error as status, JSON body and the contract schema that body must
 * match.
 */
function apiError(error: unknown): { status: number; body: unknown; schema: SchemaTypes } {
  const status = statusOf(error)

  if (isDatabaseUnavailable(error)) {
    return { status: 503, body: DATABASE_UNAVAILABLE_BODY, schema: unavailableErrorSchema }
  }
  if (status >= 500) {
    return { status: 500, body: SERVER_ERROR_BODY, schema: serverErrorSchema }
  }
  if (isMalformedJson(error)) {
    return {
      status: 400,
      body: { errors: [{ message: MALFORMED_JSON }] },
      schema: clientErrorSchema,
    }
  }
  if (error instanceof EditConflictException) {
    return {
      status,
      body: { errors: [{ message: error.message, code: error.code }], current: error.current },
      schema: conflictErrorSchema,
    }
  }
  if (error instanceof vineErrors.E_VALIDATION_ERROR) {
    return { status, body: { errors: error.messages }, schema: validationErrorSchema }
  }

  const { message, code } = error as { message: string; code?: string }
  return {
    status,
    body: { errors: [{ message: MESSAGES[code ?? ''] ?? message, code }] },
    schema: clientErrorSchema,
  }
}

const DATABASE_UNAVAILABLE_BODY = {
  errors: [
    {
      message: 'The database is unavailable, so nothing was saved. Try again in a moment.',
      code: 'E_DATABASE_UNAVAILABLE',
    },
  ],
}

/**
 * Driver errors that mean the database can't be reached right now (change
 * 04): the connection is refused or cut, PostgreSQL is shutting down or not
 * accepting connections, the database named in DATABASE_URL doesn't exist,
 * or the pool timed out waiting for a connection.
 */
const UNAVAILABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  '57P01', // admin_shutdown (connection terminated)
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08000', // connection_exception
  '08001',
  '08003',
  '08004',
  '08006',
  '3D000', // invalid_catalog_name: the database in DATABASE_URL doesn't exist
])
const UNAVAILABLE_MESSAGES =
  /Connection terminated|not currently accepting connections|terminating connection|Connection ended/i

function isDatabaseUnavailable(error: unknown) {
  const { code, name, message } = (error ?? {}) as {
    code?: string
    name?: string
    message?: string
  }
  return (
    (code !== undefined && UNAVAILABLE_CODES.has(code)) ||
    name === 'KnexTimeoutError' ||
    UNAVAILABLE_MESSAGES.test(message ?? '')
  )
}

/**
 * The HTTP status an error carries; errors without one (e.g. a failed
 * database query) are server errors.
 */
function statusOf(error: unknown) {
  const status = (error as { status?: unknown })?.status
  return typeof status === 'number' && status >= 400 ? status : 500
}

/**
 * The body parser rejects invalid JSON with the parser's own SyntaxError
 * (status 400), whose message describes the parser's internals, and a body
 * that is valid JSON but not an object or array with a plain 422.
 */
function isMalformedJson(error: unknown) {
  const { name, message } = (error ?? {}) as { name?: string; message?: string }
  return name === 'SyntaxError' || message === 'Invalid JSON, only supports object and array'
}

function isApiRequest(ctx: HttpContext) {
  return ctx.request.url().startsWith('/api/')
}

/**
 * Outside the API, whoever asks for JSON rather than a page (Inertia visits
 * ask for HTML).
 */
function wantsJson(ctx: HttpContext) {
  return ctx.request.accepts(['html', 'json']) === 'json'
}
