// The Elysia app: Better Auth mounted, OpenAPI, domain errors mapped once, and one
// instance per feature (design.md §2.9). `type App` is what Eden Treaty types against.
import { openapi } from '@elysiajs/openapi'
import { Elysia } from 'elysia'
import { Conflict, Forbidden, NotFound, Refused } from '../errors'
import type { AppDeps } from './context'
import { importRoutes } from './imports'
import { tableRoutes } from './tables'

export function createApp(deps: AppDeps) {
  return new Elysia()
    .error({ Refused, NotFound, Forbidden, Conflict })
    .onError(({ code, error, status }) => {
      switch (code) {
        case 'Refused': case 'NotFound': case 'Forbidden': case 'Conflict':
          return status(error.status, { message: error.message })
      }
    })
    .use(openapi({
      path: '/api/openapi',
      documentation: { info: { title: 'Featherbase API', version: '2.0.0-import' } },
    }))
    .mount(deps.auth.handler) // /api/auth/*
    .use(tableRoutes(deps))
    .use(importRoutes(deps))
}

export type App = ReturnType<typeof createApp>
export type { AppDeps } from './context'
