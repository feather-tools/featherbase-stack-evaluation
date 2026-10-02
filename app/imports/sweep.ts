/**
 * Imports whose worker is gone [R1d]. A job that stalls a second time is
 * deleted by the queue without failed(), and a worker that never comes back
 * recovers nothing; such an import would claim to be running forever. The
 * sweep (a scheduled job, every minute) marks it Interrupted.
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

export async function sweepStalledImports(now = DateTime.now()) {
  const cutoff = now.minus({ minutes: STALL_AFTER_MINUTES }).toJSDate()
  const stalled = await db
    .from('imports')
    .where('status', 'importing')
    .whereNotNull('started_at')
    .where((q) => q.where('progress_at', '<', cutoff).orWhereNull('progress_at'))
    .whereNotExists((q) =>
      q
        .from('queue_jobs')
        .whereIn('status', ['pending', 'active', 'delayed'])
        .whereRaw(`(data::jsonb -> 'payload' ->> 'importId')::int = imports.id`)
    )
    .select('id', 'progress_at', 'started_at', 'person_settings')
  for (const row of stalled) {
    const last = DateTime.fromJSDate(row.progress_at ?? row.started_at)
    await markInterrupted(
      row.id,
      `The import stopped: no progress since ${progressTime(last, row.person_settings.timeZone)}.`
    )
  }
  return stalled.length
}
