/**
 * The writes to an Import row that happen outside the import's transaction
 * [R1]: the run claim, progress and the Interrupted mark. Each is a single
 * autocommit statement on its own pooled connection.
 */
import db from '@adonisjs/lucid/services/db'

export const SECOND_DELIVERY =
  'The import stopped before it finished (the worker restarted). Nothing was saved.'
export const UNEXPECTED_FAILURE = 'The import failed. Nothing was saved.'

/** Claim the run; false when it was already claimed (a second delivery). */
export async function claimRun(importId: number): Promise<boolean> {
  const now = new Date()
  const claimed = await db
    .from('imports')
    .where({ id: importId, status: 'importing' })
    .whereNull('started_at')
    .update({ started_at: now, progress_at: now, progress_note: null, updated_at: now }, ['id'])
  return claimed.length > 0
}

export async function reportProgress(
  importId: number,
  processedRows: number,
  note: string | null = null
) {
  const now = new Date()
  await db.from('imports').where({ id: importId, status: 'importing' }).update({
    processed_rows: processedRows,
    progress_note: note,
    progress_at: now,
    updated_at: now,
  })
}

export async function markInterrupted(importId: number, reason: string) {
  const now = new Date()
  await db
    .from('imports')
    .where({ id: importId, status: 'importing' })
    .update({ status: 'interrupted', stop_reason: reason, progress_note: null, updated_at: now })
}
