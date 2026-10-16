import type { HttpContext } from '@adonisjs/core/http'
import DataTable from '#models/data_table'
import RowToFix from '#models/row_to_fix'
import TablePolicy from '#policies/table_policy'
import { RowsToFix, type GroupFix } from '#rows_to_fix/rows_to_fix'
import {
  assigneeOf,
  assignValidator,
  commentValidator,
  discardValidator,
  editRowValidator,
  groupFixValidator,
  rowsToFixFiltersValidator,
} from '#validators/rows_to_fix'
import type { Actor } from '#access/actor'

const actorOf = (ctx: HttpContext): Actor => ({
  user: ctx.auth.getUserOrFail(),
  bouncer: ctx.bouncer,
})

async function tableOf(ctx: HttpContext) {
  const table = await DataTable.query()
    .where('id', ctx.params.id)
    .whereNull('deleted_at')
    .firstOrFail()
  await ctx.bouncer.with(TablePolicy).authorize('view', table)
  return table
}

/** Rows to fix: fixing one row, a group, discarding, exporting. Thin: validate, authorize, call RowsToFix. */
export default class RowsToFixController {
  async update(ctx: HttpContext) {
    const { cells, version } = await ctx.request.validateUsing(editRowValidator)
    const row = await RowToFix.findOrFail(ctx.params.id)
    const table = await DataTable.findOrFail(row.tableId)
    await ctx.bouncer.with(TablePolicy).authorize('view', table)
    return { row: await RowsToFix.edit(actorOf(ctx), row.id, cells, version) }
  }

  async fix(ctx: HttpContext) {
    const table = await tableOf(ctx)
    const { rowIds, ...body } = await ctx.request.validateUsing(groupFixValidator)
    // A missing value is refused by RowsToFix for the fixes that need one (G5).
    const fix = { ...body, value: body.value ?? '' } as GroupFix
    return RowsToFix.groupFix(actorOf(ctx), table, fix, rowIds)
  }

  async discard(ctx: HttpContext) {
    const table = await tableOf(ctx)
    const { rowIds, reason } = await ctx.request.validateUsing(discardValidator)
    return RowsToFix.discard(actorOf(ctx), table, rowIds, reason)
  }

  async assign(ctx: HttpContext) {
    const table = await tableOf(ctx)
    const { rowIds, assigneeId } = await ctx.request.validateUsing(assignValidator)
    return RowsToFix.assign(actorOf(ctx), table, rowIds, assigneeId)
  }

  async comment(ctx: HttpContext) {
    const { body } = await ctx.request.validateUsing(commentValidator)
    return RowsToFix.comment(actorOf(ctx), ctx.params.id, body)
  }

  async export(ctx: HttpContext) {
    const table = await tableOf(ctx)
    const filters = await ctx.request.validateUsing(rowsToFixFiltersValidator, {
      data: ctx.request.qs(),
    })
    const { bytes, fileName } = await RowsToFix.export(actorOf(ctx), table, {
      importId: filters.import,
      problem: filters.problem,
      status: filters.status,
      assignee: assigneeOf(filters.assignee),
    })
    ctx.response.header(
      'content-type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    )
    ctx.response.attachment(fileName)
    return ctx.response.send(bytes)
  }
}
