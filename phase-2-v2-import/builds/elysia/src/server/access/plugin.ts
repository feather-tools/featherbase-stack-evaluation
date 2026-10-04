// Elysia macros for access (FRAMEWORK-USAGE.md): signedIn, admin, and table:'<right>'.
// Every /api route sits behind signedIn; everything that belongs to a table is nested
// under /api/tables/:tableId so the table macro guards it (design.md §7).
import { Elysia } from 'elysia'
import type { Right } from '../../shared/types'
import type { Auth } from '../auth/auth'
import type { Db } from '../db/client'
import { getDesign, NotFound } from '../designs'
import { rightsOn, type Actor } from './index'


type SessionUser = { id: string; name: string; email: string; role?: string | null; timeZone?: string | null; dateOrder?: string | null; country?: string | null }

export const toActor = (u: SessionUser): Actor => ({
  id: u.id, name: u.name, email: u.email, isAdmin: u.role === 'admin',
  timeZone: u.timeZone ?? null, dateOrder: u.dateOrder ?? null, country: u.country ?? null,
})

export function accessPlugin(deps: { db: Db; auth: Auth }) {
  const actorOf = async (headers: Headers) => {
    const session = await deps.auth.api.getSession({ headers })
    return session ? toActor(session.user as SessionUser) : null
  }
  return new Elysia({ name: 'access' })
    .macro('signedIn', {
      async resolve({ request, status }) {
        const actor = await actorOf(request.headers)
        if (!actor) return status(401, { message: 'Sign in first.' })
        return { actor }
      },
    })
    .macro('admin', {
      async resolve({ request, status }) {
        const actor = await actorOf(request.headers)
        if (!actor) return status(401, { message: 'Sign in first.' })
        if (!actor.isAdmin) return status(403, { message: 'Only admins can do this.' })
        return { actor }
      },
    })
    .macro({
      /** table: '<right>' resolves { actor, table, rights } from params.tableId; 404 without view. */
      table: (right: Right) => ({
        async resolve({ request, params, status }) {
          const actor = await actorOf(request.headers)
          if (!actor) return status(401, { message: 'Sign in first.' })
          const tableId = Number((params as Record<string, string>).tableId)
          if (!Number.isInteger(tableId) || tableId < 1 || tableId > 2_147_483_647) return status(404, { message: 'Not found.' })
          const rights = await rightsOn(deps.db, actor, tableId)
          if (!rights.view) return status(404, { message: 'Not found.' })
          if (!rights[right]) return status(403, { message: "You don't have the right to do this." })
          try {
            return { actor, table: await getDesign(deps.db, tableId), rights }
          } catch (e) {
            if (e instanceof NotFound) return status(404, { message: 'Not found.' })
            throw e
          }
        },
      }),
    })
}
