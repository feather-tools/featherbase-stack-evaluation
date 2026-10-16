import { Elysia, t } from 'elysia'
import { accessPlugin, readingDefaults } from '../access'
import { Forbidden } from '../errors'
import * as RowsToFix from '../rows-to-fix'
import { hintsOf, type AppDeps } from './context'
import { Id } from './schemas'
import { REASONS, type ReasonCode } from '../../shared/wording'

const Filter = t.Object({
  importId: t.Optional(Id),
  problem: t.Optional(t.String()),
  status: t.Optional(t.Union([t.Literal('open'), t.Literal('discarded'), t.Literal('added'), t.Literal('updated')])),
  assignee: t.Optional(t.String()),
})

const Fix = t.Object({
  kind: t.Union([t.Literal('round'), t.Literal('add-option'), t.Literal('fill'), t.Literal('long-text')]),
  columnId: Id,
  // the problem the fix is for: one of the reasons a value can have (F28)
  code: t.UnionEnum(Object.keys(REASONS) as [ReasonCode, ...ReasonCode[]]),
  value: t.Optional(t.String({ maxLength: 10_000 })),
  useDefault: t.Optional(t.Boolean()),
})

/** Everything here is nested under the table, so the table macro guards it (design.md §7). */
export const rowsToFixRoutes = (deps: AppDeps) =>
  new Elysia({ prefix: '/api/tables/:tableId/rows-to-fix', tags: ['Rows to fix'] })
    .use(accessPlugin(deps))
    .get('/', ({ table, rights, query, actor, headers }) => RowsToFix.listRows(deps.db, table, rights, query, readingDefaults(actor, hintsOf(headers)).timeZone), {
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
      params: t.Object({ tableId: t.String(), rowId: Id }),
      body: t.Object({ cells: t.Record(t.String(), t.String({ maxLength: 100_000 })), version: t.Integer() }),
      detail: { summary: 'Edit a waiting row; it is checked again and saved as soon as it fits' },
    })
    .post('/fixes', ({ table, rights, body, actor }) =>
      RowsToFix.applyFix(deps.db, table.id, rights, body.fix as RowsToFix.Fix, body.rowIds, actor.id), {
      table: 'view',
      body: t.Object({ fix: Fix, rowIds: t.Optional(t.Array(Id)) }),
      detail: { summary: 'Fix a group at once, for all the rows with that problem or only the selected ones' },
    })
    .post('/discard', ({ table, rights, body, actor }) => RowsToFix.discard(deps.db, table.id, rights, body.rowIds, body.reason, actor.id), {
      table: 'view',
      body: t.Object({ rowIds: t.Array(Id, { minItems: 1 }), reason: t.String({ maxLength: 1000 }) }),
      detail: { summary: 'Discard waiting rows with a reason' },
    })
    .get('/assignees', ({ table, rights }) => {
      if (!(rights.add || rights.edit)) throw new Forbidden()
      return RowsToFix.assignees(deps.db, table)
    }, { table: 'view', detail: { summary: 'People who can be assigned waiting rows: those who can fix them' } })
    .post('/assign', ({ table, rights, body, actor }) => RowsToFix.assign(deps.db, table, rights, body.rowIds, body.userId, actor.id), {
      table: 'view',
      body: t.Object({ rowIds: t.Array(Id, { minItems: 1 }), userId: t.Union([t.String({ minLength: 1, maxLength: 64 }), t.Null()]) }),
      detail: { summary: 'Assign waiting rows to someone who can fix them' },
    })
    .post('/:rowId/comments', ({ table, params, body, actor }) => RowsToFix.comment(deps.db, table.id, params.rowId, body.body, actor.id), {
      table: 'view',
      params: t.Object({ tableId: t.String(), rowId: Id }),
      body: t.Object({ body: t.String({ maxLength: 5000 }) }),
      detail: { summary: 'Comment on a waiting row (anyone who can view the table)' },
    })

export const assignedRoutes = (deps: AppDeps) =>
  new Elysia({ tags: ['Rows to fix'] })
    .use(accessPlugin(deps))
    .get('/api/assigned-to-me', ({ actor }) => RowsToFix.assignedToMe(deps.db, actor), {
      signedIn: true, detail: { summary: 'My waiting rows, by table' },
    })
