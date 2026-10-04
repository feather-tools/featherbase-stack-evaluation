import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { accessPlugin, canCreateTablesIn, isTimeZone, readingDefaults, validCountry } from '../access'
import { Refused } from '../errors'
import { addColumnByHand } from '../designs'
import { COLUMN_TYPES } from '../../shared/types'
import { modules, tableGrants, tables } from '../db/schema'
import { listRecords } from '../records'
import { openCount } from '../rows-to-fix'
import { rowsToFixTab } from '../../shared/wording'
import { hintsOf, type AppDeps } from './context'

export const tableRoutes = (deps: AppDeps) =>
  new Elysia({ tags: ['Tables'] })
    .use(accessPlugin(deps))
    .get('/api/me', ({ actor, headers }) => ({ ...actor, reading: readingDefaults(actor, hintsOf(headers)) }), {
      signedIn: true,
      detail: { summary: 'Who I am, and how values are read and shown for me' },
    })
    .patch('/api/me/settings', async ({ body, request }) => {
      if (body.timeZone && !isTimeZone(body.timeZone)) throw new Refused(`"${body.timeZone}" isn't a time zone.`)
      if (body.country && !validCountry(body.country)) throw new Refused(`"${body.country}" isn't a country.`)
      await deps.auth.api.updateUser({ headers: request.headers, body })
      return { ok: true }
    }, {
      signedIn: true,
      body: t.Object({
        timeZone: t.Optional(t.Union([t.String(), t.Null()])),
        dateOrder: t.Optional(t.Union([t.Literal('day/month'), t.Literal('month/day'), t.Null()])),
        country: t.Optional(t.Union([t.String({ minLength: 2, maxLength: 2 }), t.Null()])),
      }),
      detail: { summary: 'Profile settings: time zone, date order, country' },
    })
    .get('/api/modules', async ({ actor }) => {
      const mods = await deps.db.select().from(modules).orderBy(asc(modules.name))
      const visible = actor.isAdmin
        ? await deps.db.select({ id: tables.id, name: tables.name, moduleId: tables.moduleId }).from(tables).where(isNull(tables.trashedAt)).orderBy(asc(tables.name))
        : await deps.db.selectDistinct({ id: tables.id, name: tables.name, moduleId: tables.moduleId }).from(tables)
            .leftJoin(tableGrants, and(eq(tableGrants.tableId, tables.id), eq(tableGrants.userId, actor.id)))
            .where(and(isNull(tables.trashedAt), or(eq(tables.ownerId, actor.id), inArray(tables.id, deps.db.select({ id: tableGrants.tableId }).from(tableGrants).where(eq(tableGrants.userId, actor.id))))))
            .orderBy(asc(tables.name))
      const out = []
      for (const m of mods) {
        const ts = visible.filter((v) => v.moduleId === m.id)
        const canCreateTables = await canCreateTablesIn(deps.db, actor, m.id)
        if (ts.length || canCreateTables) out.push({ id: m.id, name: m.name, canCreateTables, tables: ts.map(({ id, name }) => ({ id, name })) })
      }
      return out
    }, { signedIn: true, detail: { summary: 'Modules I can see, with the tables I can view in each' } })
    .get('/api/tables/:tableId', async ({ table, rights }) => ({ ...table, rights, rowsToFixTab: rowsToFixTab(await openCount(deps.db, table.id)) }), {
      table: 'view',
      detail: { summary: "A table's design and my rights on it" },
    })
    .post('/api/tables/:tableId/columns', ({ table, body }) => addColumnByHand(deps.db, table.id, body), {
      table: 'change_columns',
      body: t.Object({ name: t.String({ maxLength: 1000 }), type: t.UnionEnum(COLUMN_TYPES.filter((c) => c !== 'link') as [Exclude<(typeof COLUMN_TYPES)[number], 'link'>]) }),
      detail: { summary: 'Add a column by hand (needs the right to change columns; refused while an import runs)' },
    })
    .get('/api/tables/:tableId/records', ({ table, query }) =>
      listRecords(deps.db, table, { offset: query.offset ?? 0, limit: Math.min(query.limit ?? 100, 500) }), {
      table: 'view',
      query: t.Object({ offset: t.Optional(t.Integer({ minimum: 0 })), limit: t.Optional(t.Integer({ minimum: 1 })) }),
      detail: { summary: 'Records, 100 at a time, read-only' },
    })
