import { eq } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { accessPlugin, readingDefaults } from '../access'
import { tables } from '../db/schema'
import { listTrash, lockTable, restoreTable, trashTable } from '../designs'
import { Forbidden, NotFound } from '../errors'
import * as Imports from '../imports'
import { hintsOf, type AppDeps } from './context'
import { Id } from './schemas'

const download = (f: { name: string; mime: string; bytes: Uint8Array }, set: { headers: Record<string, string | number> }) => {
  set.headers['content-type'] = f.mime || 'application/octet-stream'
  set.headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`
  return new Response(f.bytes as Uint8Array<ArrayBuffer>)
}

/** See past imports, Undo an import, and the trash (design.md §7 lists the right for each). */
export const historyRoutes = (deps: AppDeps) =>
  new Elysia({ tags: ['History'] })
    .use(accessPlugin(deps))
    .get('/api/tables/:tableId/imports', ({ table, actor, headers }) =>
      Imports.listForTable(deps.db, table.id, actor, readingDefaults(actor, hintsOf(headers)).timeZone), {
      table: 'view', detail: { summary: "A table's import history" },
    })
    .get('/api/tables/:tableId/imports/:importId/file', async ({ table, actor, params, set }) =>
      download(await Imports.originalFile(deps.db, params.importId, actor, table.id), set), {
      table: 'view', params: t.Object({ tableId: t.String(), importId: Id }),
      detail: { summary: 'The original file, exactly as uploaded (needs edit rights)' },
    })
    .get('/api/tables/:tableId/imports/:importId/undo', ({ table, actor, params }) => Imports.undoWarning(deps.db, table.id, params.importId, actor), {
      table: 'view', params: t.Object({ tableId: t.String(), importId: Id }),
      detail: { summary: 'What undoing this import would do' },
    })
    .post('/api/tables/:tableId/imports/:importId/undo', ({ table, actor, params }) => Imports.undo(deps.db, table.id, params.importId, actor), {
      table: 'view', params: t.Object({ tableId: t.String(), importId: Id }),
      detail: { summary: 'Undo an import (the importer, the table owner or an admin)' },
    })
    .get('/api/admin/imports', ({ actor, headers }) => Imports.listAll(deps.db, actor, readingDefaults(actor, hintsOf(headers)).timeZone), {
      admin: true, detail: { summary: "The app's Imports page: every import, removed tables included" },
    })
    .get('/api/admin/imports/:importId/file', async ({ actor, params, set }) => download(await Imports.originalFile(deps.db, params.importId, actor), set), {
      admin: true, params: t.Object({ importId: Id }), detail: { summary: 'Any import\'s original file, for admins' },
    })
    .post('/api/tables/:tableId/remove', ({ table, actor }) =>
      deps.db.transaction(async (tx) => {
        await lockTable(tx, table.id)
        await trashTable(tx, table.id, actor.id)
        return { removed: true }
      }), { table: 'own', detail: { summary: 'Remove a table: it goes to the trash' } })
    .get('/api/trash', ({ actor }) => listTrash(deps.db, actor), { signedIn: true, detail: { summary: 'My tables in the trash' } })
    .post('/api/trash/:tableId/restore', async ({ actor, params }) => {
      const [tb] = await deps.db.select().from(tables).where(eq(tables.id, params.tableId))
      if (!tb?.trashedAt) throw new NotFound()
      if (!actor.isAdmin && tb.ownerId !== actor.id) throw new Forbidden('Only the table\'s owner or an admin can restore it.')
      await deps.db.transaction(async (tx) => {
        await lockTable(tx, tb.id)
        await restoreTable(tx, tb.id)
      })
      return { restored: true }
    }, { signedIn: true, params: t.Object({ tableId: Id }), detail: { summary: 'Restore a table from the trash' } })
