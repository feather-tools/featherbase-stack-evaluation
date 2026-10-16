/**
 * Rows waiting in an existing table, held the way an import into that
 * table holds them: the cells are read from a real workbook with the
 * table's columns, checked by RecordStore, and the misfits held. Quicker
 * than a whole import when a test is only about the waiting rows.
 */
import db from '@adonisjs/lucid/services/db'
import type DataTable from '#models/data_table'
import type User from '#models/user'
import { TableCatalog } from '#tables/table_catalog'
import { RecordStore, type RowOutcome } from '#records/record_store'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { openWorkbook } from '#imports/workbook'
import { decideReading, readCell } from '#values/main'
import { buildSheet, type ExcelCell } from './workbook_builder.js'
import { makeImportRow } from './api_import.js'
import { INDIA } from './read_cells.js'

export async function holdRows(
  user: User,
  table: DataTable,
  fileName: string,
  rows: Record<string, ExcelCell>[]
) {
  const shape = await TableCatalog.shape(table)
  const header = shape.columns.map((c) => c.name)
  const file = buildSheet([header, ...rows.map((r) => header.map((name) => r[name] ?? null))])
  const sheet = openWorkbook(file, fileName)
  const data = sheet.rows(sheet.defaultSheet).slice(1)
  const imp = await makeImportRow(user, table.moduleId, {
    destination: 'existing',
    tableId: table.id,
    tableName: table.name,
    fileName,
    status: 'done',
    totalRows: rows.length,
  })
  const readings = shape.columns.map((column, i) =>
    decideReading(
      data.map((r) => r.cells[i] ?? { kind: 'blank' }),
      column,
      INDIA,
      {}
    )
  )
  for (const [i, column] of shape.columns.entries()) {
    await db.table('import_columns').insert({
      import_id: imp.id,
      position: i + 1,
      header: column.name,
      action: 'mapped',
      column_id: column.id,
      date_order: readings[i].dateOrder,
      time_zone: readings[i].timeZone,
      phone_country: readings[i].phoneCountry,
      percent_reading: readings[i].percentReading,
    })
  }
  const writes = data.map((row) => ({
    ref: row.rowNumber,
    action: 'add' as const,
    cells: new Map(
      shape.columns.map((column, i) => [
        column.ref,
        readCell(row.cells[i] ?? { kind: 'blank' }, column, readings[i]),
      ])
    ),
  }))
  const outcomes = await RecordStore.for(shape).check(writes)
  const waiting = outcomes.filter(
    (o): o is Extract<RowOutcome, { result: 'problems' }> => o.result === 'problems'
  )
  await db.transaction((trx) =>
    RowsToFix.hold(trx, {
      tableId: table.id,
      importId: imp.id,
      outcomes: waiting,
      rows: new Map(data.map((r) => [r.rowNumber, r])),
      columnIds: new Map(shape.columns.map((c, i) => [i + 1, c.id!])),
    })
  )
  return imp
}
