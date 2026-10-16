/**
 * When an import counts as Queued ("Waiting for another import", "Run again").
 */
/** The note a run shows while another import into its table holds it [O1]. */
export const WAITING_NOTE = 'Waiting for another import into'

/** Queued: not yet started by a worker, or waiting for another import into its table. */
export function isQueued(imp: { status: string; startedAt: unknown; progressNote: string | null }) {
  return (
    imp.status === 'importing' &&
    (!imp.startedAt || Boolean(imp.progressNote?.startsWith(WAITING_NOTE)))
  )
}
