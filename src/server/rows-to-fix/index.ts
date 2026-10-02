// Rows to fix (tables/rows-to-fix). saveIntoTable is the one save path into a table, for
// imports and fixes alike (design.md §2.7). Slice 4 adds listing, fixing, discarding,
// assigning, comments and export.
import type { SourceCell } from '../cells'
import type { Tx } from '../db/client'
import { addedRecords, rowsToFix } from '../db/schema'
import type { TableDesign } from '../designs'
import { saveRows, type RowIntent, type SavedOutcome } from '../records'

/** What an import row carries so that, if it doesn't fit, it can wait with its cells. */
export type ImportRowRef = {
  /** the file's own cells, by file column position (1-based) */
  original: Record<number, SourceCell>
  /** a SourceCell per table column id, for re-reading later */
  current: Record<string, SourceCell>
}

export type SaveResult = { outcomes: SavedOutcome<ImportRowRef>[]; added: number; updated: number; unchanged: number; held: number }

export async function saveIntoTable(
  tx: Tx, design: TableDesign, intents: RowIntent<ImportRowRef>[], actorId: string,
  meta: { importId: number; onBatch?: (done: number) => Promise<void> },
): Promise<SaveResult> {
  const outcomes = await saveRows(tx, design, intents, actorId, { importId: meta.importId, onBatch: meta.onBatch })
  const added = outcomes.filter((o) => o.kind === 'add')
  for (let i = 0; i < added.length; i += 5000)
    await tx.insert(addedRecords).values(added.slice(i, i + 5000).map((o) => ({ importId: meta.importId, tableId: design.id, recordId: o.recordId! })))
  const misfits = outcomes.filter((o) => o.kind === 'fix')
  for (let i = 0; i < misfits.length; i += 2000)
    await tx.insert(rowsToFix).values(misfits.slice(i, i + 2000).map((o) => ({
      tableId: design.id, importId: meta.importId, rowNumber: o.rowNumber,
      originalCells: o.ref.original, currentCells: o.ref.current,
      action: intents[0]?.action ?? 'add', resolvedAction: o.resolvedAction, matchedRecord: o.matchedRecordId ?? null,
      problems: o.problems, status: 'open',
    })))
  return {
    outcomes, added: added.length, held: misfits.length,
    updated: outcomes.filter((o) => o.kind === 'update').length,
    unchanged: outcomes.filter((o) => o.kind === 'unchanged').length,
  }
}
