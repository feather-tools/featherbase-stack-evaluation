/**
 * The writes to an Import row that happen outside the import's transaction
 * [R1]: the run claim, progress, the heartbeat and the Interrupted mark.
 * Each is a single autocommit statement on its own pooled connection. A
 * run's writes count only while the import is importing and the run is its
 * current attempt: a late worker, or an older attempt, changes nothing.
 */
import db from '@adonisjs/lucid/services/db'

export const SECOND_DELIVERY =
  'The import stopped before it finished (the worker restarted). Nothing was saved.'
export const UNEXPECTED_FAILURE = 'The import failed. Nothing was saved.'

/** The current attempt's import, still running. */
const current = (importId: number, attempt: number) =>
  db.from('imports').where({ id: importId, status: 'importing', attempt })

/** Claim the run; false when this attempt was already claimed (a second delivery) or is not current. */
export async function claimRun(importId: number, attempt: number): Promise<boolean> {
  const now = new Date()
  const claimed = await current(importId, attempt).whereNull('started_at').update(
    {
      started_at: now,
      heartbeat_at: now,
      progress_at: now,
      progress_note: null,
      updated_at: now,
    },
    ['id']
  )
  return claimed.length > 0
}

export async function reportProgress(
  importId: number,
  attempt: number,
  processedRows: number,
  note: string | null = null
) {
  const now = new Date()
  await current(importId, attempt).update({
    processed_rows: processedRows,
    progress_note: note,
    progress_at: now,
    heartbeat_at: now,
    updated_at: now,
  })
}

/** "This worker is alive", every few seconds while it runs. */
export async function heartbeat(importId: number, attempt: number) {
  await current(importId, attempt).update({ heartbeat_at: new Date() })
}

/** Mark an import Interrupted; with `attempt`, only while that attempt is the current one. */
export async function markInterrupted(importId: number, reason: string, attempt?: number) {
  const now = new Date()
  const query = db.from('imports').where({ id: importId, status: 'importing' })
  if (attempt !== undefined) query.where('attempt', attempt)
  await query.update({
    status: 'interrupted',
    stop_reason: reason,
    progress_note: null,
    updated_at: now,
  })
}
