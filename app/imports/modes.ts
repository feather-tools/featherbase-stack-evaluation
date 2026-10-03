/**
 * Add or update rows, for an existing table: which modes are offered, which
 * is chosen, and the column rows match on. Internal to the importer.
 */
import type { ImportDraft, ImportMode, Review } from '#shared/review'
import type { ShapeColumn, TableShape } from '#tables/types'
import type { PlannedColumn } from './column_planner.js'
import { allows, rightsForMode } from '#access/write_rights'

export type ModeChoice = {
  modes: NonNullable<Review['modes']>
  mode: ImportMode
  /** The column rows match on; none when adding every row. */
  matchOn: ShapeColumn | null
  blockers: string[]
  /** The mode I asked for needs a right I don't have: what Import refuses with (H1, V6). */
  refused?: string
}

/**
 * Rows match on the key column, or on a unique column I choose. When the
 * file has the column rows would match on (the one I chose, else the key),
 * "Update matching rows" is chosen for me; otherwise "Add every row". With
 * no key and no unique column only adding is offered. Only the modes my
 * rights allow are offered.
 */
export function chooseMode(
  draft: ImportDraft,
  table: TableShape,
  columns: PlannedColumn[],
  rights: { add: boolean; edit: boolean }
): ModeChoice {
  const key = table.columns.find((c) => c.ref === table.keyRef)
  const matchColumns = [
    ...(key ? [key] : []),
    ...table.columns.filter((c) => c.unique && c !== key),
  ]
  // Only what I could do by hand: adding needs the right to add records,
  // updating the right to edit them ("Who can import").
  const offered = (
    matchColumns.length ? (['add', 'update', 'update_and_add'] as const) : (['add'] as const)
  ).filter((m) => allows(rights, m)) as ImportMode[]
  const inFile = (column: ShapeColumn) => columns.some((c) => c.mapTo === column.id)
  const chosen = matchColumns.find((c) => c.id === draft.matchColumnId)
  const wouldMatch = chosen ?? key
  const preferred: ImportMode = wouldMatch && inFile(wouldMatch) ? 'update' : 'add'
  const mode =
    draft.mode && offered.includes(draft.mode)
      ? draft.mode
      : offered.includes(preferred)
        ? preferred
        : (offered[0] ?? 'add')
  const matchOn = mode === 'add' ? null : (wouldMatch ?? null)
  // The review shows the fallback; pressing Import with a mode I may not use is refused.
  const refused =
    draft.mode && draft.mode !== mode
      ? rightsForMode(draft.mode).add && !rights.add
        ? `You can’t add records in ${table.name}.`
        : rightsForMode(draft.mode).edit && !rights.edit
          ? `You can’t edit records in ${table.name}.`
          : undefined
      : undefined
  const blockers: string[] = []
  if (mode !== 'add' && !matchOn) blockers.push('Choose the column to match rows on.')
  if (matchOn && !inFile(matchOn)) {
    blockers.push(`Map a file column to ${matchOn.name} to match rows on it.`)
  }
  return {
    mode,
    matchOn,
    blockers,
    ...(refused ? { refused } : {}),
    modes: {
      offered,
      mode,
      matchColumns: matchColumns.map((c) => ({ id: c.id!, name: c.name })),
      matchColumnId: matchOn?.id ?? null,
      askMatch: !key,
    },
  }
}
