/**
 * Existing tables for tests, made the way the app makes them (TableCatalog),
 * with optional records.
 */
import db from '@adonisjs/lucid/services/db'
import type Module from '#models/module'
import type User from '#models/user'
import DataTable from '#models/data_table'
import { TableCatalog } from '#tables/table_catalog'
import type { ColumnSpec, TableShape } from '#tables/types'
import type { ColumnType, StoredValue } from '#shared/types'

type ColumnDef =
  | string
  | ({ name: string; type?: ColumnType; key?: boolean } & Partial<
      Omit<ColumnSpec, 'name' | 'type'>
    >)

export async function makeTable(
  module: Module,
  name: string,
  owner: User,
  columns: ColumnDef[],
  records: Record<string, StoredValue>[] = []
): Promise<{ table: DataTable; shape: TableShape }> {
  const specs: (ColumnSpec & { key?: boolean })[] = columns.map((c, i) => {
    const def = typeof c === 'string' ? { name: c } : c
    return {
      ref: `p${i + 1}`,
      position: i + 1,
      required: false,
      unique: false,
      ...def,
      type: def.type ?? 'text',
    }
  })
  const key = specs.find((s) => s.key)
  const shape = await db.transaction((trx) =>
    TableCatalog.createTable(trx, {
      moduleId: module.id,
      moduleName: module.name,
      name,
      ownerId: owner.id,
      columns: specs.map(({ key: _key, ...s }) => ({
        ...s,
        unique: s.unique || Boolean(_key),
        required: s.required || Boolean(_key),
      })),
      keyRef: key?.ref ?? null,
    })
  )
  const rows = records.map((record) => {
    const row: Record<string, unknown> = {
      created_at: new Date(),
      created_by: owner.id,
      updated_at: new Date(),
      updated_by: owner.id,
    }
    for (const column of shape.columns) {
      if (column.name in record) row[column.physical!] = record[column.name]
    }
    return row
  })
  for (let i = 0; i < rows.length; i += 1000) {
    await db.table(`data.${shape.physical}`).multiInsert(rows.slice(i, i + 1000))
  }
  return { table: await DataTable.findOrFail(shape.id!), shape }
}
