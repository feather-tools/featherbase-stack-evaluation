/**
 * The values a Link column matches against (tables/reading-cell-values,
 * "Links"): the linked table's key and display column values, lowercased
 * and trimmed, to record ids.
 */
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import DataTable from '#models/data_table'
import type { LinkIndex } from '#values/types'
import { DATA_SCHEMA } from '#tables/physical'

function indexOf(rows: Record<string, unknown>[], column: string | null) {
  if (!column) return null
  const index = new Map<string, number[]>()
  for (const row of rows) {
    const value = row[column]
    if (value === null || value === undefined) continue
    const key = String(value).trim().toLowerCase()
    index.set(key, [...(index.get(key) ?? []), Number(row.id)])
  }
  return index
}

export async function loadLinkIndex(
  tableId: number,
  client?: TransactionClientContract
): Promise<LinkIndex> {
  const table = await DataTable.findOrFail(tableId, { client })
  const key = table.keyColumnId ? `c_${table.keyColumnId}` : null
  const display = table.displayColumnId ? `c_${table.displayColumnId}` : null
  const columns = ['id', ...new Set([key, display].filter((c): c is string => c !== null))]
  const rows = await (client ?? db).from(`${DATA_SCHEMA}.${table.physicalName}`).select(columns)
  const titles = new Map<number, string>()
  for (const row of rows) {
    const title = (display && row[display]) ?? (key && row[key]) ?? null
    if (title !== null && title !== undefined) titles.set(Number(row.id), String(title))
  }
  return {
    tableName: table.name,
    byKey: indexOf(rows, key),
    byDisplay: indexOf(rows, display),
    titles,
  }
}

/** Link indexes for several linked tables. */
export async function loadLinkIndexes(
  tableIds: Iterable<number>,
  client?: TransactionClientContract
) {
  const indexes = new Map<number, LinkIndex>()
  for (const id of new Set(tableIds)) indexes.set(id, await loadLinkIndex(id, client))
  return indexes
}
