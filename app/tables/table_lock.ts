/**
 * The per-table write lock an import holds for its whole run [R2, O1]: a
 * transaction-scoped advisory lock, first in every path's lock order. A fix
 * in Rows to fix takes it too, so it waits for a running import into the
 * same table (V10). A new table's import locks its module and name instead.
 */
import type { QueryClientContract } from '@adonisjs/lucid/types/database'

const EXISTING_TABLE = 1
const NEW_TABLE = 2

/** Wait for (then hold, until the transaction ends) the lock on an existing table. */
export async function lockTable(trx: QueryClientContract, tableId: number) {
  await trx.rawQuery('SELECT pg_advisory_xact_lock(?, ?)', [EXISTING_TABLE, tableId])
}

/** Take the lock if it is free; false while another transaction holds it. */
export async function tryLockTable(trx: QueryClientContract, tableId: number): Promise<boolean> {
  const result = await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, ?) AS locked', [
    EXISTING_TABLE,
    tableId,
  ])
  return Boolean(result.rows[0]?.locked)
}

/** Take a new table's lock if it is free; false while another transaction holds it. */
export async function tryLockNewTable(trx: QueryClientContract, moduleId: number, name: string) {
  const result = await trx.rawQuery('SELECT pg_try_advisory_xact_lock(?, hashtext(?)) AS locked', [
    NEW_TABLE,
    `${moduleId}:${name.toLowerCase()}`,
  ])
  return Boolean(result.rows[0]?.locked)
}

/** The same for a table an import is about to create: its module and lowercased name. */
export async function lockNewTable(trx: QueryClientContract, moduleId: number, name: string) {
  await trx.rawQuery('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
    NEW_TABLE,
    `${moduleId}:${name.toLowerCase()}`,
  ])
}
