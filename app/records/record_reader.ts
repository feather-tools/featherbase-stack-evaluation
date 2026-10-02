/**
 * Reading records for the table view: one page, in id order, keyed by
 * column ref, with each record's id and version.
 */
import db from '@adonisjs/lucid/services/db'
import type { StoredValue } from '#shared/types'
import type { TableShape } from '#tables/types'
import { DATA_SCHEMA } from '#tables/physical'

export type RecordRow = { id: number; version: number; values: Record<string, StoredValue> }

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
  const records: RecordRow[] = rows.map((row) => ({
    id: Number(row.id),
    version: row.version,
    values: Object.fromEntries(shape.columns.map((c) => [c.ref, serialize(row[c.physical!])])),
  }))
  return { records, total: Number(count) }
}
