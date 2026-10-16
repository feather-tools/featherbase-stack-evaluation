/**
 * Rows to fix as the page and the API see them (design.md §2.6).
 */
import type { ColumnType } from './types.js'

export type RowStatus = 'open' | 'added' | 'updated' | 'discarded'

export type RowsToFixFilters = {
  importId?: number
  /** A reason's text, such as "isn't a whole number". */
  problem?: string
  status?: RowStatus
  /** "me", or a person's id: rows assigned to them. */
  assignee?: 'me' | number
}

export type RowToFixView = {
  id: number
  version: number
  rowNumber: number
  importId: number
  fileName: string
  action: 'add' | 'update'
  status: RowStatus
  /** Current values as written, by table column id. */
  cells: Record<string, string>
  /** The file's value, by table column id, where it differs from the current one. */
  original: Record<string, string>
  /** Problem column ids, for highlighting. */
  problemColumns: number[]
  /** "Rating: “n/a” isn't a whole number; Supplier name: is blank". */
  problems: string
  discardedReason: string | null
  /** Open, and every problem gone (after an edit, or a change to the table): "Fits now" with Save. */
  fitsNow: boolean
  /** I have the right this row's action needs (adding, or editing for an update). */
  canSave: boolean
  assignedTo: { id: number; name: string } | null
  /** Oldest first; `at` is an ISO instant. */
  comments: { by: string; at: string; body: string }[]
}

/** A fix for a kind of problem ("Fix a group at once"), as offered. */
export type GroupFixOffer =
  | { kind: 'round'; columnId: number; label: string; rows: number }
  | { kind: 'add_option'; columnId: number; value: string; label: string; rows: number }
  | { kind: 'fill'; columnId: number; label: string; rows: number; defaultValue: string | null }
  | { kind: 'make_long_text'; columnId: number; label: string; rows: number }

export type RowsToFixPage = {
  columns: { id: number; name: string; type: ColumnType }[]
  rows: RowToFixView[]
  total: number
  filters: RowsToFixFilters
  /** `createdAt` (ISO) tells apart imports of files with one name. */
  imports: { id: number; fileName: string; createdAt: string }[]
  problems: string[]
  fixes: GroupFixOffer[]
  /** People rows can be assigned to: those who can fix them. */
  assignees: { id: number; name: string }[]
  can: { fix: boolean; changeColumns: boolean; assign: boolean; comment: boolean }
}
