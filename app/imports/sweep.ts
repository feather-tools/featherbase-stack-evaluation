/**
 * Imports whose worker is gone [R1d]. A job that stalls a second time is
 * deleted by the queue without failed(), and a worker that never comes back
 * recovers nothing; such an import would claim to be running forever. Each
 * worker writes a heartbeat while it runs; the sweep marks an import whose
 * heartbeat has stopped Interrupted.
 */
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import type Import from '#models/import'
import { markInterrupted } from './status.js'

export const STALL_AFTER_MINUTES = 2

/** "2 Oct 10:42", in the importing person's time zone. */
export function progressTime(at: DateTime, timeZone: string) {
  return at.setZone(timeZone).toFormat('d LLL HH:mm')
}

/** "No progress since 2 Oct 10:42." while an import has made no progress for 2 minutes. */
export function stalledLine(imp: Import, now = DateTime.now()): string | null {
  if (imp.status !== 'importing' || !imp.startedAt) return null
  const last = imp.progressAt ?? imp.startedAt
  if (now.diff(last, 'minutes').minutes < STALL_AFTER_MINUTES) return null
  return `No progress since ${progressTime(last, imp.personSettings.timeZone)}.`
}

/** A worker that hasn't said it is alive for this long is gone. */
export const DEAD_AFTER_SECONDS = 30

/**
 * Imports whose worker has gone quiet: claimed, still importing, and no
 * heartbeat for 30 s. Run every minute by the scheduler, and whenever an
 * import or the history is read, so a dead worker shows as stopped well
 * under a minute after it died. An import waiting for a worker (not yet
 * claimed) is left alone.
 */
export async function sweepStalledImports(now = DateTime.now()) {
  const cutoff = now.minus({ seconds: DEAD_AFTER_SECONDS }).toJSDate()
  const dead = await db
    .from('imports')
    .where('status', 'importing')
    .whereNotNull('started_at')
    .where((q) =>
      q
        .where('heartbeat_at', '<', cutoff)
        .orWhere((n) => n.whereNull('heartbeat_at').where('started_at', '<', cutoff))
    )
    .select('id', 'attempt', 'heartbeat_at', 'started_at', 'person_settings')
  for (const row of dead) {
    const last = DateTime.fromJSDate(row.heartbeat_at ?? row.started_at)
    await markInterrupted(
      row.id,
      `The import stopped: its worker stopped responding at ${progressTime(last, row.person_settings.timeZone)}. Nothing was saved.`,
      row.attempt
    )
  }
  return dead.length
}
