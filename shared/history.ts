/**
 * An import's history line, as the table's Imports tab and the app's
 * Imports page show it ("See past imports").
 */
import { DateTime } from 'luxon'

export type ImportLine = {
  id: number
  fileName: string
  /** The table's name at the time, kept after the table is removed. */
  tableName: string
  tableId: number | null
  /** The table is in the trash, or gone. */
  tableRemoved: boolean
  createdBy: string
  /** ISO instant. */
  createdAt: string
  status: 'Queued' | 'Importing' | 'Done' | 'Interrupted' | 'Undone'
  /** "2 added · 8 updated · 1 sent to Rows to fix"; blank until the import is done. */
  counts: string
  /** "4 of 18 left to fix": of the rows it sent to Rows to fix, how many are still open. */
  leftToFix: string | null
  /** Interrupted because someone took its new table's name first: that table. */
  importInto: { tableId: number; name: string } | null
  /** Why an interrupted import stopped. */
  stopReason: string | null
  undone: { by: string; at: string } | null
  can: { download: boolean; undo: boolean; runAgain: boolean }
}

/** "1 Oct 10:42" in the viewer's time zone, with the year when it isn't this year ("1 Oct 2025 10:42"). */
export function formatWhen(iso: string, timeZone: string, now = DateTime.now()): string {
  const at = DateTime.fromISO(iso).setZone(timeZone)
  return at.toFormat(at.year === now.setZone(timeZone).year ? 'd LLL HH:mm' : 'd LLL yyyy HH:mm')
}

/** "Undone by Siraj, 1 Oct 10:42". */
export function undoneText(undone: { by: string; at: string }, timeZone: string): string {
  return `Undone by ${undone.by}, ${formatWhen(undone.at, timeZone)}`
}
