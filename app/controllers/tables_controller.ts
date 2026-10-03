import type { HttpContext } from '@adonisjs/core/http'
import DataTable from '#models/data_table'
import TablePolicy from '#policies/table_policy'
import { TableCatalog } from '#tables/table_catalog'
import { listRecords } from '#records/record_reader'
import RowToFix from '#models/row_to_fix'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { assigneeOf, tablePageValidator } from '#validators/rows_to_fix'
import { ImportHistory } from '#imports/import_history'

const PER_PAGE = 100

/** The read-only table view. */
export default class TablesController {
  async show({ params, request, inertia, bouncer, auth }: HttpContext) {
    const table = await DataTable.query()
      .where('id', params.id)
      .whereNull('deleted_at')
      .firstOrFail()
    await bouncer.with(TablePolicy).authorize('view', table)
    const shape = await TableCatalog.shape(table)
    const query = await request.validateUsing(tablePageValidator, { data: request.qs() })
    const page = query.page ?? 1
    const { records, total } = await listRecords(shape, { page, perPage: PER_PAGE })
    const tab = query.tab ?? 'records'
    const openRows = await RowToFix.query()
      .where({ table_id: table.id, status: 'open' })
      .count('* as n')
    const actor = { user: auth.getUserOrFail(), bouncer }
    return inertia.render('tables/show', {
      tab,
      rowsToFix:
        tab === 'rows-to-fix'
          ? await RowsToFix.list(actor, table, {
              importId: query.import,
              problem: query.problem,
              status: query.status,
              assignee: assigneeOf(query.assignee),
            })
          : null,
      imports: tab === 'imports' ? await ImportHistory.lines(actor, { tableId: table.id }) : null,
      rowsToFixCount: Number(openRows[0].$extras.n),
      table: { id: table.id, name: table.name, moduleId: table.moduleId },
      columns: shape.columns.map((c) => ({
        ref: c.ref,
        name: c.name,
        type: c.type,
        decimalPlaces: c.decimalPlaces ?? null,
        currency: c.currency ?? null,
        dateFormat: c.dateFormat ?? null,
      })),
      records,
      total,
      page,
      perPage: PER_PAGE,
      canRemove: await bouncer.with(TablePolicy).allows('own', table),
    })
  }

  /** Remove a table: it goes to the trash, with its records and its import history kept. */
  async remove({ params, bouncer, auth, request, response, session }: HttpContext) {
    const table = await DataTable.query()
      .where('id', params.id)
      .whereNull('deleted_at')
      .firstOrFail()
    await bouncer.with(TablePolicy).authorize('own', table)
    await TableCatalog.trash(table, auth.getUserOrFail().id)
    if (request.accepts(['html', 'json']) === 'json') return { removed: true }
    session.flash('success', `${table.name} is in the trash.`)
    return response.redirect().toRoute('home')
  }

  /** The trash: tables I own (all of them for an admin) that were removed, newest first. */
  async trash({ inertia, bouncer }: HttpContext) {
    const removed = await DataTable.query()
      .whereNotNull('deleted_at')
      .preload('module')
      .orderBy('deleted_at', 'desc')
    const tables = []
    for (const table of removed) {
      if (await bouncer.with(TablePolicy).allows('own', table)) {
        tables.push({
          id: table.id,
          name: table.name,
          moduleName: table.module.name,
          removedAt: table.deletedAt!.toISO()!,
        })
      }
    }
    return inertia.render('trash/index', { tables })
  }

  /** Bring a table back from the trash. */
  async restore({ params, bouncer, request, response, session }: HttpContext) {
    const table = await DataTable.query()
      .where('id', params.id)
      .whereNotNull('deleted_at')
      .firstOrFail()
    await bouncer.with(TablePolicy).authorize('own', table)
    await TableCatalog.restore(table)
    if (request.accepts(['html', 'json']) === 'json') return { restored: true }
    session.flash('success', `${table.name} is back.`)
    return response.redirect().toRoute('tables.show', { id: table.id })
  }
}
