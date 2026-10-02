import type { HttpContext } from '@adonisjs/core/http'
import DataTable from '#models/data_table'
import TablePolicy from '#policies/table_policy'
import { TableCatalog } from '#tables/table_catalog'
import { listRecords } from '#records/record_reader'
import RowToFix from '#models/row_to_fix'

const PER_PAGE = 100

/** The read-only table view. */
export default class TablesController {
  async show({ params, request, inertia, bouncer }: HttpContext) {
    const table = await DataTable.query()
      .where('id', params.id)
      .whereNull('deleted_at')
      .firstOrFail()
    await bouncer.with(TablePolicy).authorize('view', table)
    const shape = await TableCatalog.shape(table)
    const page = Math.max(1, Number(request.input('page', 1)) || 1)
    const { records, total } = await listRecords(shape, { page, perPage: PER_PAGE })
    const tab = request.input('tab') === 'rows-to-fix' ? 'rows-to-fix' : 'records'
    const openRows = await RowToFix.query()
      .where({ table_id: table.id, status: 'open' })
      .count('* as n')
    return inertia.render('tables/show', {
      tab,
      rowsToFixCount: Number(openRows[0].$extras.n),
      table: { id: table.id, name: table.name, moduleId: table.moduleId },
      columns: shape.columns.map((c) => ({
        ref: c.ref,
        name: c.name,
        type: c.type,
        decimalPlaces: c.decimalPlaces ?? null,
        currency: c.currency ?? null,
      })),
      records,
      total,
      page,
      perPage: PER_PAGE,
    })
  }
}
