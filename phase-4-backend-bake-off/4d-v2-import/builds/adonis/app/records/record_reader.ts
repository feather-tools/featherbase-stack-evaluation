/**
 * Reading records for the table view: one page, in id order, keyed by
 * column ref, with each record's id and version.
 */
import db from '@adonisjs/lucid/services/db'
import type { StoredValue } from '#shared/types'
import type { TableShape } from '#tables/types'
import { DATA_SCHEMA } from '#tables/physical'
import DataTable from '#models/data_table'

export type RecordRow = {
  id: number
  version: number
  values: Record<string, StoredValue>
  /** For Link columns: the linked record's display value, by column ref. */
  titles: Record<string, string>
}

function serialize(value: unknown): StoredValue {
  if (value instanceof Date) return value.toISOString()
  return value as StoredValue
}

export async function listRecords(shape: TableShape, options: { page: number; perPage: number }) {
  const table = `${DATA_SCHEMA}.${shape.physical}`
  const [{ count }] = await db.from(table).count('* as count')
  const rows = await db
    .from(table)
    .orderBy('id')
    .limit(options.perPage)
    .offset((options.page - 1) * options.perPage)
  const titles = await linkTitles(shape, rows)
  const records: RecordRow[] = rows.map((row) => ({
    id: Number(row.id),
    version: row.version,
    values: Object.fromEntries(shape.columns.map((c) => [c.ref, serialize(row[c.physical!])])),
    titles: Object.fromEntries(
      shape.columns
        .filter((c) => c.type === 'link' && row[c.physical!] !== null)
        .map((c) => [
          c.ref,
          titles.get(c.ref)?.get(Number(row[c.physical!])) ?? `#${row[c.physical!]}`,
        ])
    ),
  }))
  return { records, total: Number(count) }
}

/** The display value of every record the page links to, per Link column. */
async function linkTitles(shape: TableShape, rows: Record<string, any>[]) {
  const out = new Map<string, Map<number, string>>()
  for (const column of shape.columns.filter((c) => c.type === 'link' && c.linkTableId)) {
    const ids = [...new Set(rows.map((r) => r[column.physical!]).filter((v) => v !== null))].map(
      Number
    )
    const linked = await DataTable.find(column.linkTableId!)
    const display = linked?.displayColumnId ?? linked?.keyColumnId
    if (!linked || !display || ids.length === 0) continue
    const found = await db
      .from(`${DATA_SCHEMA}.${linked.physicalName}`)
      .whereIn('id', ids)
      .select('id', `c_${display} as title`)
    out.set(column.ref, new Map(found.map((f) => [Number(f.id), String(f.title ?? `#${f.id}`)])))
  }
  return out
}
