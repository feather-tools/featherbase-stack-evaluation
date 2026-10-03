// The Elysia app: Better Auth mounted, OpenAPI, domain errors mapped once, and one
// instance per feature (design.md §2.9). `type App` is what Eden Treaty types against.
import { openapi } from '@elysiajs/openapi'
import { Elysia } from 'elysia'
import { Busy, Conflict, Forbidden, NotFound, Refused } from '../errors'
import { CHECK_THE_REQUEST, INTERNAL, validationMessage } from './errors'
import { CLIENT_IP_HEADER } from '../auth/auth'
import type { AppDeps } from './context'
import { importRoutes } from './imports'
import { assignedRoutes, rowsToFixRoutes } from './rows-to-fix'
import { historyRoutes } from './history'
import { tableRoutes } from './tables'

export function createApp(deps: AppDeps) {
  return new Elysia()
    .error({ Refused, NotFound, Forbidden, Conflict, Busy })
    // the one mapping from errors to answers; it must never throw itself, or Elysia answers a bare 500
    .onError(({ code, error, status, params, query }) => {
      try {
        switch (code) {
          case 'Refused': case 'NotFound': case 'Forbidden': case 'Conflict': case 'Busy':
            return status(error.status, { message: error.message })
          case 'VALIDATION':
            return status(422, { message: validationMessage(error, { params: params as Record<string, string>, query: query as Record<string, string> }) })
          case 'NOT_FOUND':
            return status(404, { message: 'Not found.' })
          case 'PARSE':
            return status(400, { message: "Check the request: it isn't valid JSON or form data." })
          default:
            console.error('[featherbase]', error)
            return status(500, { message: INTERNAL })
        }
      } catch (e) {
        console.error('[featherbase] while answering an error', e)
        return code === 'VALIDATION' ? status(422, { message: CHECK_THE_REQUEST }) : status(500, { message: INTERNAL })
      }
    })
    .use(openapi({
      path: '/api/openapi',
      documentation: { info: { title: 'Featherbase API', version: '2.0.0-import' } },
    }))
    // Better Auth on its own GET and POST routes rather than a root mount: Elysia matches GET routes
    // before ALL ones, so a mount (or .all) would be shadowed by the production SPA fallback GET /*.
    // The handler reads the raw request, so Elysia doesn't parse the body.
    .get('/api/auth/*', ({ request, server }) => deps.auth.handler(withClientIp(request, server)), { detail: { hide: true } })
    .post('/api/auth/*', ({ request, server }) => deps.auth.handler(withClientIp(request, server)), { detail: { hide: true } })
    .use(tableRoutes(deps))
    .use(importRoutes(deps))
    .use(rowsToFixRoutes(deps))
    .use(assignedRoutes(deps))
    .use(historyRoutes(deps))
}

/** Better Auth rate-limits per client IP; give it the socket's address in a header only we set. */
function withClientIp(request: Request, server: { requestIP(r: Request): { address: string } | null } | null) {
  const ip = server?.requestIP(request)?.address
  if (!ip) return request
  const headers = new Headers(request.headers)
  headers.set(CLIENT_IP_HEADER, ip)
  return new Request(request, { headers })
}

export type App = ReturnType<typeof createApp>
export type { AppDeps } from './context'
