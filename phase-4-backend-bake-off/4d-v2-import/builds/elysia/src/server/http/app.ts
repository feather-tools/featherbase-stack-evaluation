// The Elysia app: Better Auth mounted, OpenAPI, domain errors mapped once, and one
// instance per feature (design.md §2.9). `type App` is what Eden Treaty types against.
import { openapi } from '@elysiajs/openapi'
import { Elysia } from 'elysia'
import { Busy, Conflict, Forbidden, NotFound, Refused } from '../errors'
import { CHECK_THE_REQUEST, INTERNAL, validationMessage } from './errors'
import { TOO_LARGE } from '../../shared/wording'
import { CLIENT_IP_HEADER } from '../auth/auth'
import type { AppDeps } from './context'
import { importRoutes } from './imports'
import { assignedRoutes, rowsToFixRoutes } from './rows-to-fix'
import { historyRoutes } from './history'
import { tableRoutes } from './tables'
import { MAX_UPLOAD_BYTES } from '../imports'

export function createApp(deps: AppDeps) {
  // Bun refuses a body over its own limit with a bare 413 before the app sees it, so its limit is set
  // well above ours, and an upload whose declared size is over 50 MB (plus the form's own few bytes)
  // is answered here, before its body is read, with the spec's sentence (F35)
  return new Elysia({ serve: { maxRequestBodySize: 1024 * 1024 * 1024 } })
    .onRequest(async ({ request, status }) => {
      const declared = Number(request.headers.get('content-length') ?? 0)
      if (request.method === 'POST' && new URL(request.url).pathname === '/api/imports/files' && declared > MAX_UPLOAD_BYTES + 64 * 1024) {
        // the body is read and thrown away chunk by chunk, so the connection can carry the next request
        if (request.body) for await (const _ of request.body) { /* discard */ }
        return status(413, { message: TOO_LARGE })
      }
    })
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
