/**
 * RecordStore: the one row-write path (design.md §2.4). The importer and
 * Rows to fix both call `check` and `save`; the table's rules, versions,
 * history and batching stay in here.
 */
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import type User from '#models/user'
import type { CellRead } from '#values/types'
import type { Problem, StoredValue } from '#shared/types'
import type { ShapeColumn, TableShape } from '#tables/types'
import { DATA_SCHEMA } from '#tables/physical'
import { isTextLike, normalizeKey, uniqueIndexExpression } from '#shared/keys'

const NUMERIC_TYPES = new Set(['whole_number', 'number', 'currency', 'percent'])

export type RowWrite = {
  /** The caller's name for the row: the spreadsheet row number for an import. */
  ref: number
  action: 'add' | 'update' | 'add-or-update'
  matchOn?: string
  /** Cells by column ref, already read by Values. */
  cells: Map<string, CellRead>
}

export type RowOutcome =
  | { ref: number; result: 'added' | 'updated' | 'unchanged'; recordId: number }
  | {
      ref: number
      result: 'problems'
      problems: Problem[]
      action: 'add' | 'update'
      matchedRecordId?: number
    }

/** Decided, not yet written: a row that fits, with its values by column ref. */
type Decision =
  | { ref: number; fits: true; action: 'add'; values: Map<string, StoredValue> }
  | Extract<RowOutcome, { result: 'problems' }>

/** Postgres allows 65,535 parameters per statement; stay well under it. */
const MAX_PARAMETERS = 30_000

export class RecordStore {
  /** Keys of the rows saved so far by this store: one import is one pass, in file order. */
  private readonly seenInPass = new Map<string, Map<string, number>>()

  private constructor(
    private readonly table: TableShape,
    private readonly trx: TransactionClientContract | undefined
  ) {}

  /** A table that exists, or a planned one (id null, no rows yet). */
  static for(table: TableShape, trx?: TransactionClientContract) {
    return new RecordStore(table, trx)
  }

  /**
   * Each row's outcome, without writing anything; the rows are checked
   * against each other as one pass. Never touches a sequence.
   */
  async check(rows: RowWrite[]): Promise<RowOutcome[]> {
    const decisions = await this.decide(rows)
    return decisions.map((d) =>
      'fits' in d ? { ref: d.ref, result: 'added' as const, recordId: 0 } : d
    )
  }

  /** Decide again, then write the rows that fit. */
  async save(rows: RowWrite[], by: User, context: { importId?: number; note?: string } = {}) {
    if (!this.table.id || !this.table.physical) throw new Error('save() needs a table that exists')
    const decisions = await this.decide(rows, this.seenInPass)
    const adds = decisions.filter((d): d is Extract<Decision, { fits: true }> => 'fits' in d)
    const ids = await this.insert(adds, by, context)
    return decisions.map((d): RowOutcome => {
      if (!('fits' in d)) return d
      return { ref: d.ref, result: 'added', recordId: ids.get(d.ref)! }
    })
  }

  /**
   * The table's rules for each row, in table column order: the cell's own
   * problem; "is blank" in a required column; for key and unique columns,
   * "is also in row <n>" when an earlier row of this pass holds the same
   * value (compared with normalizeKey). `seen` is that pass's memory.
   */
  private async decide(
    rows: RowWrite[],
    seen = new Map<string, Map<string, number>>()
  ): Promise<Decision[]> {
    const existing = await this.existingKeys(rows)
    return rows.map((row) => {
      // A row's own cell problems come first, then the table's rules, each in
      // column order ("Rating: “n/a” isn't a whole number; Supplier name: is blank").
      const cellProblems: Problem[] = []
      const ruleProblems: Problem[] = []
      const values = new Map<string, StoredValue>()
      const named = (column: ShapeColumn) =>
        column.id === undefined
          ? { column: column.name }
          : { column: column.name, columnId: column.id }
      for (const column of this.table.columns) {
        const read = row.cells.get(column.ref)
        if (!read) continue
        if (!read.fits) {
          cellProblems.push({ ...named(column), value: read.written ?? null, reason: read.reason })
          continue
        }
        values.set(column.ref, read.value)
        if (read.value === null) {
          if (column.required)
            ruleProblems.push({ ...named(column), value: null, reason: { code: 'blank' } })
          continue
        }
        if (column.unique || column.ref === this.table.keyRef) {
          const key = normalizeKey(read.value, column.type)
          if (key === null) continue
          const earlier = seen.get(column.ref) ?? new Map<string, number>()
          seen.set(column.ref, earlier)
          const first = earlier.get(key)
          if (existing.get(column.ref)?.has(key)) {
            ruleProblems.push({
              ...named(column),
              value: String(read.value),
              reason: { code: 'already_exists' },
            })
          } else if (first !== undefined) {
            ruleProblems.push({
              ...named(column),
              value: String(read.value),
              reason: { code: 'repeated_in_file', params: { row: first } },
            })
          } else {
            earlier.set(key, row.ref)
          }
        }
      }
      const problems = [...cellProblems, ...ruleProblems]
      if (problems.length) return { ref: row.ref, result: 'problems', problems, action: 'add' }
      return { ref: row.ref, fits: true, action: 'add', values }
    })
  }

  /**
   * The key and unique values these rows hold that the table already has,
   * compared with normalizeKey through the same expression as the unique
   * index. A planned table has none.
   */
  private async existingKeys(rows: RowWrite[]): Promise<Map<string, Set<string>>> {
    const found = new Map<string, Set<string>>()
    if (!this.table.id || !this.table.physical) return found
    for (const column of this.table.columns) {
      if (!(column.unique || column.ref === this.table.keyRef) || !column.physical) continue
      const keys = new Set<string>()
      for (const row of rows) {
        const read = row.cells.get(column.ref)
        const key = read?.fits ? normalizeKey(read.value, column.type) : null
        if (key !== null) keys.add(key)
      }
      if (keys.size === 0) continue
      const expression = uniqueIndexExpression(`"${column.physical}"`, column.type)
      // Numbers compare as numbers (4.50 is 4.5); text-like values by the index expression.
      const cast = isTextLike(column.type)
        ? 'text'
        : NUMERIC_TYPES.has(column.type)
          ? 'numeric'
          : 'text'
      const rowsFound = await this.client()
        .from(`${DATA_SCHEMA}.${this.table.physical}`)
        .whereRaw(`(${expression})::${cast} = ANY(?::${cast}[])`, [[...keys]])
        .select(this.client().raw(`(${expression})::text AS key`))
      found.set(
        column.ref,
        new Set(rowsFound.map((r: { key: string }) => normalizeKey(r.key, column.type)!))
      )
    }
    return found
  }

  private client() {
    return this.trx ?? db.connection()
  }

  private async insert(
    adds: Extract<Decision, { fits: true }>[],
    by: User,
    context: { importId?: number; note?: string }
  ): Promise<Map<number, number>> {
    const ids = new Map<number, number>()
    if (adds.length === 0) return ids
    const columns: ShapeColumn[] = this.table.columns.filter((c) => c.physical)
    const now = DateTime.now().toUTC().toISO()!
    const perRow = columns.length + 4
    const chunkSize = Math.max(1, Math.floor(MAX_PARAMETERS / perRow))
    const client = this.client()

    for (let i = 0; i < adds.length; i += chunkSize) {
      const chunk = adds.slice(i, i + chunkSize)
      const records = chunk.map((add) => {
        const record: Record<string, unknown> = {
          created_at: now,
          created_by: by.id,
          updated_at: now,
          updated_by: by.id,
        }
        for (const column of columns) record[column.physical!] = add.values.get(column.ref) ?? null
        return record
      })
      const inserted: { id: string | number }[] = await client
        .insertQuery()
        .table(`${DATA_SCHEMA}.${this.table.physical}`)
        .multiInsert(records)
        .returning('id')
      inserted.forEach((row, index) => ids.set(chunk[index].ref, Number(row.id)))

      await client
        .insertQuery()
        .table('record_history')
        .multiInsert(
          chunk.map((add) => ({
            table_id: this.table.id,
            record_id: ids.get(add.ref),
            version: 1,
            user_id: by.id,
            at: now,
            action: 'added',
            changes: JSON.stringify(
              Object.fromEntries(columns.map((c) => [c.id, add.values.get(c.ref) ?? null]))
            ),
            note: context.note ?? (context.importId ? 'imported' : null),
          }))
        )
      if (context.importId) {
        await client
          .insertQuery()
          .table('import_added_records')
          .multiInsert(
            chunk.map((add) => ({ import_id: context.importId, record_id: ids.get(add.ref) }))
          )
      }
    }
    return ids
  }
}
