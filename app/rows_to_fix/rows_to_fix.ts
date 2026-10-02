/**
 * RowsToFix (design.md §2.6): rows that couldn't join a table wait here
 * until people fix them. This file grows with tasks 4.3–4.4; `hold` is what
 * the import run uses.
 */
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { RowOutcome } from '#records/record_store'
import type { SourceCell } from '#shared/types'
import type { SheetRow } from '#imports/workbook'

type Waiting = Extract<RowOutcome, { result: 'problems' }>

export class RowsToFix {
  /**
   * Hold the rows that don't fit, inside the import's transaction, so an
   * interrupted import holds nothing. Each row keeps the file's cells as they
   * were (by position) and its current cells by table column id.
   */
  static async hold(
    trx: TransactionClientContract,
    input: {
      tableId: number
      importId: number
      outcomes: Waiting[]
      rows: Map<number, SheetRow>
      /** File position (1-based) → the table column it went into. */
      columnIds: Map<number, number>
    }
  ): Promise<number> {
    if (input.outcomes.length === 0) return 0
    const now = new Date()
    const records = input.outcomes.map((outcome) => {
      const row = input.rows.get(outcome.ref)!
      const original: SourceCell[] = row.cells.map((c) => c ?? { kind: 'blank' })
      const current: Record<string, SourceCell> = {}
      for (const [position, columnId] of input.columnIds) {
        current[columnId] = row.cells[position - 1] ?? { kind: 'blank' }
      }
      return {
        table_id: input.tableId,
        import_id: input.importId,
        row_number: outcome.ref,
        original_cells: JSON.stringify(original),
        current_cells: JSON.stringify(current),
        action: outcome.action,
        matched_record: outcome.matchedRecordId ?? null,
        problems: JSON.stringify(outcome.problems),
        status: 'open',
        created_at: now,
        updated_at: now,
      }
    })
    for (let i = 0; i < records.length; i += 1000) {
      await trx
        .insertQuery()
        .table('rows_to_fix')
        .multiInsert(records.slice(i, i + 1000))
    }
    return records.length
  }
}
