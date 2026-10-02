import { Elysia, t } from 'elysia'
import { accessPlugin } from '../access'
import * as RowsToFix from '../rows-to-fix'
import type { AppDeps } from './context'

const Filter = t.Object({
  importId: t.Optional(t.Integer()),
  problem: t.Optional(t.String()),
  status: t.Optional(t.Union([t.Literal('open'), t.Literal('discarded'), t.Literal('added'), t.Literal('updated')])),
  assignee: t.Optional(t.String()),
})

const Fix = t.Object({
  kind: t.Union([t.Literal('round'), t.Literal('add-option'), t.Literal('fill'), t.Literal('long-text')]),
  columnId: t.Integer(),
  code: t.String(),
  value: t.Optional(t.String({ maxLength: 10_000 })),
})

/** Everything here is nested under the table, so the table macro guards it (design.md §7). */
export const rowsToFixRoutes = (deps: AppDeps) =>
  new Elysia({ prefix: '/api/tables/:tableId/rows-to-fix', tags: ['Rows to fix'] })
    .use(accessPlugin(deps))
    .get('/', ({ table, rights, query }) => RowsToFix.listRows(deps.db, table, rights, query), {
      table: 'view', query: Filter,
      detail: { summary: "The table's waiting rows, with their problems and the fixes they have" },
    })
    .get('/export', async ({ table, rights, query, set }) => {
      const { name, bytes } = await RowsToFix.exportList(deps.db, table, rights, query)
      set.headers['content-type'] = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      set.headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`
      return new Response(bytes as Uint8Array<ArrayBuffer>)
    }, { table: 'view', query: Filter, detail: { summary: 'Export the rows I see as .xlsx' } })
    .patch('/:rowId', ({ table, rights, params, body, actor }) =>
      RowsToFix.editRow(deps.db, table.id, rights, params.rowId, body, actor.id), {
      table: 'view',
      params: t.Object({ tableId: t.String(), rowId: t.Integer() }),
      body: t.Object({ cells: t.Record(t.String(), t.String({ maxLength: 100_000 })), version: t.Integer() }),
      detail: { summary: 'Edit a waiting row; it is checked again and saved as soon as it fits' },
    })
    .post('/fixes', ({ table, rights, body, actor }) =>
      RowsToFix.applyFix(deps.db, table.id, rights, body.fix as RowsToFix.Fix, body.rowIds, actor.id), {
      table: 'view',
      body: t.Object({ fix: Fix, rowIds: t.Optional(t.Array(t.Integer())) }),
      detail: { summary: 'Fix a group at once, for all the rows with that problem or only the selected ones' },
    })
    .post('/discard', ({ table, rights, body }) => RowsToFix.discard(deps.db, table.id, rights, body.rowIds, body.reason), {
      table: 'view',
      body: t.Object({ rowIds: t.Array(t.Integer(), { minItems: 1 }), reason: t.String({ maxLength: 1000 }) }),
      detail: { summary: 'Discard waiting rows with a reason' },
    })
