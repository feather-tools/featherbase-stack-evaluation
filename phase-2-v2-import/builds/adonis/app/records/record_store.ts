/**
 * RecordStore: the one row-write path (design.md §2.4). The importer and
 * Rows to fix both call `check` and `save`; the table's rules, versions,
 * history and batching stay in here.
 */
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract, TransactionClientContract } from '@adonisjs/lucid/types/database'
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

/**
 * Decided, not yet written: a row that fits, with its values by column ref.
 * An update holds only the cells the file gives (a blank cell keeps the
 * stored value) and the record it matched.
 */
type Fits = {
  ref: number
  fits: true
  action: 'add' | 'update'
  values: Map<string, StoredValue>
  recordId?: number
}
type Decision = Fits | Extract<RowOutcome, { result: 'problems' }>

/** How a value is cast in a VALUES list, per column type, to compare and write it exactly. */
function castOf(type: ShapeColumn['type']) {
  if (NUMERIC_TYPES.has(type)) return 'numeric'
  switch (type) {
    case 'date':
      return 'date'
    case 'date_time':
      return 'timestamptz'
    case 'yes_no':
      return 'boolean'
    case 'multiple_choice':
      return 'text[]'
    case 'link':
      return 'bigint'
    default:
      return 'text'
  }
}

/** Postgres allows 65,535 parameters per statement; stay well under it. */
const MAX_PARAMETERS = 30_000

export class RecordStore {
  /** Keys of the rows saved so far by this store: one import is one pass, in file order. */
  private readonly seenInPass = new Map<string, Map<string, number>>()

  private constructor(
    private readonly table: TableShape,
    private readonly trx: QueryClientContract | undefined
  ) {}

  /** A table that exists, or a planned one (id null, no rows yet). */
  static for(table: TableShape, trx?: QueryClientContract) {
    return new RecordStore(table, trx)
  }

  /**
   * Each row's outcome, without writing anything; the rows are checked
   * against each other as one pass. Never touches a sequence.
   */
  async check(rows: RowWrite[]): Promise<RowOutcome[]> {
    const decisions = await this.decide(rows)
    const updates = decisions.filter((d): d is Fits => 'fits' in d && d.action === 'update')
    const changed = await this.changedRows(updates)
    return decisions.map((d): RowOutcome => {
      if (!('fits' in d)) return d
      if (d.action === 'add') return { ref: d.ref, result: 'added', recordId: 0 }
      return {
        ref: d.ref,
        result: changed.has(d.ref) ? 'updated' : 'unchanged',
        recordId: d.recordId!,
      }
    })
  }

  /**
   * Decide again, then write the rows that fit: insert the adds, update the
   * changed matches. A row the unique index rejects (its value was saved by
   * someone else after this check) comes back as "already exists".
   */
  async save(rows: RowWrite[], by: User, context: { importId?: number; note?: string } = {}) {
    if (!this.table.id || !this.table.physical) throw new Error('save() needs a table that exists')
    const decisions = await this.decide(rows, this.seenInPass)
    const fitting = decisions.filter((d): d is Fits => 'fits' in d)
    const added = await this.insert(
      fitting.filter((d) => d.action === 'add'),
      by,
      context
    )
    const updated = await this.update(
      fitting.filter((d) => d.action === 'update'),
      by,
      context
    )
    return decisions.map((d): RowOutcome => {
      if (!('fits' in d)) return d
      const rejected = added.rejected.get(d.ref) ?? updated.rejected.get(d.ref)
      if (rejected) {
        return {
          ref: d.ref,
          result: 'problems',
          problems: [rejected],
          action: d.action,
          ...(d.recordId === undefined ? {} : { matchedRecordId: d.recordId }),
        }
      }
      if (d.action === 'add') {
        return { ref: d.ref, result: 'added', recordId: added.ids.get(d.ref)! }
      }
      return {
        ref: d.ref,
        result: updated.refs.has(d.ref) ? 'updated' : 'unchanged',
        recordId: d.recordId!,
      }
    })
  }

  /** Rows of any table that link to these records: each table's name and how many of its rows. */
  async linkedFrom(recordIds: number[]): Promise<{ table: string; rows: number }[]> {
    const client = this.client()
    const linking = await client
      .from('data_columns')
      .join('data_tables', 'data_tables.id', 'data_columns.table_id')
      .where('data_columns.link_table_id', this.table.id!)
      .select('data_columns.id as column_id', 'data_tables.id as table_id', 'data_tables.name')
    const found: { table: string; rows: number }[] = []
    for (const link of linking) {
      const [count] = await client
        .from(`${DATA_SCHEMA}.t_${link.table_id}`)
        .whereIn(`c_${link.column_id}`, recordIds)
        .count('* as n')
      if (Number(count.n)) found.push({ table: link.name, rows: Number(count.n) })
    }
    return found
  }

  /**
   * Rows of other tables that link to any of this table's rows (V14): each
   * table's name and how many. Links within the table itself don't count;
   * they go to the trash with it.
   */
  async linkedFromOtherTables(): Promise<{ table: string; rows: number }[]> {
    const client = this.client()
    const linking = await client
      .from('data_columns')
      .join('data_tables', 'data_tables.id', 'data_columns.table_id')
      .where('data_columns.link_table_id', this.table.id!)
      .whereNot('data_tables.id', this.table.id!)
      .select('data_columns.id as column_id', 'data_tables.id as table_id', 'data_tables.name')
    const found: { table: string; rows: number }[] = []
    for (const link of linking) {
      const [count] = await client
        .from(`${DATA_SCHEMA}.t_${link.table_id}`)
        .whereNotNull(`c_${link.column_id}`)
        .count('* as n')
      if (Number(count.n)) found.push({ table: link.name, rows: Number(count.n) })
    }
    return found
  }

  /**
   * Remove records, each with a "removed" history row carrying `note`.
   * Refused, removing nothing, while rows of any table link to them (Q18):
   * the result names each such table and how many of its rows link.
   */
  async remove(
    recordIds: number[],
    by: User,
    note: string
  ): Promise<{ removed: number } | { linkedFrom: { table: string; rows: number }[] }> {
    if (!this.table.id || !this.table.physical)
      throw new Error('remove() needs a table that exists')
    if (recordIds.length === 0) return { removed: 0 }
    const client = this.client()
    const linkedFrom = await this.linkedFrom(recordIds)
    if (linkedFrom.length) return { linkedFrom }
    const records = await client
      .from(`${DATA_SCHEMA}.${this.table.physical}`)
      .whereIn('id', recordIds)
      .select('id', 'version')
    if (records.length === 0) return { removed: 0 }
    const now = DateTime.now().toUTC().toISO()!
    await client
      .insertQuery()
      .table('record_history')
      .multiInsert(
        records.map((r: { id: number; version: number }) => ({
          table_id: this.table.id,
          record_id: r.id,
          version: r.version + 1,
          user_id: by.id,
          at: now,
          action: 'removed',
          changes: JSON.stringify({}),
          note,
        }))
      )
    await client.from(`${DATA_SCHEMA}.${this.table.physical}`).whereIn('id', recordIds).delete()
    return { removed: records.length }
  }

  /**
   * The table's rules for each row, in table column order: the cell's own
   * problem; "is blank" in a required column of a row being added; for key
   * and unique columns, "already exists" when another record holds the value
   * and "is also in row <n>" when an earlier row of this pass does (both
   * compared with normalizeKey). An update or add-or-update row first
   * matches its record on `matchOn`; an update that matches nothing gets
   * "matches no row in <table>", or "is blank" for a blank key. `seen` is
   * the pass's memory.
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

      const matchColumn = row.matchOn
        ? this.table.columns.find((c) => c.ref === row.matchOn)
        : undefined
      // Without a column to match on, nothing can be updated (the review blocks that).
      let action: 'add' | 'update' = row.action === 'update' && matchColumn ? 'update' : 'add'
      let recordId: number | undefined
      let keyProblem: Problem | undefined
      if (row.action !== 'add' && matchColumn) {
        const read = row.cells.get(matchColumn.ref)
        if (read?.fits) {
          const key = normalizeKey(read.value, matchColumn.type)
          recordId = key === null ? undefined : existing.get(matchColumn.ref)?.get(key)
          if (recordId !== undefined) action = 'update'
          else if (row.action === 'update') {
            keyProblem =
              key === null
                ? { ...named(matchColumn), value: null, reason: { code: 'blank' } }
                : {
                    ...named(matchColumn),
                    value: String(read.value),
                    reason: { code: 'key_no_match', params: { table: this.table.name } },
                  }
          }
        }
      }

      for (const column of this.table.columns) {
        const read = row.cells.get(column.ref)
        if (column === matchColumn && keyProblem) {
          ruleProblems.push(keyProblem)
          continue
        }
        if (!read) {
          if (action === 'add' && column.required)
            ruleProblems.push({ ...named(column), value: null, reason: { code: 'blank' } })
          continue
        }
        if (!read.fits) {
          cellProblems.push({ ...named(column), value: read.written ?? null, reason: read.reason })
          continue
        }
        if (read.value === null) {
          // In an update, a blank cell keeps the stored value.
          if (action === 'update') continue
          values.set(column.ref, null)
          if (column.required)
            ruleProblems.push({ ...named(column), value: null, reason: { code: 'blank' } })
          continue
        }
        values.set(column.ref, read.value)
        if (column.unique || column.ref === this.table.keyRef) {
          const key = normalizeKey(read.value, column.type)
          if (key === null) continue
          const earlier = seen.get(column.ref) ?? new Map<string, number>()
          seen.set(column.ref, earlier)
          const first = earlier.get(key)
          const holder = existing.get(column.ref)?.get(key)
          if (holder !== undefined && holder !== recordId) {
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
      // The match column identifies the record; it is never rewritten.
      if (action === 'update' && matchColumn) values.delete(matchColumn.ref)
      const problems = [...cellProblems, ...ruleProblems]
      if (problems.length) {
        return {
          ref: row.ref,
          result: 'problems',
          problems,
          action,
          ...(recordId === undefined ? {} : { matchedRecordId: recordId }),
        }
      }
      return { ref: row.ref, fits: true, action, values, recordId }
    })
  }

  /**
   * The key and unique values these rows hold that the table already has,
   * with the record holding each, compared with normalizeKey through the
   * same expression as the unique index. A planned table has none.
   */
  private async existingKeys(rows: RowWrite[]): Promise<Map<string, Map<string, number>>> {
    const found = new Map<string, Map<string, number>>()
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
        .select('id', this.client().raw(`(${expression})::text AS key`))
      found.set(
        column.ref,
        new Map(
          rowsFound.map((r: { id: number; key: string }) => [
            normalizeKey(r.key, column.type)!,
            Number(r.id),
          ])
        )
      )
    }
    return found
  }

  private client() {
    return this.trx ?? db.connection()
  }

  /**
   * Matched rows as a VALUES list (ref, record id, then each column the
   * file gives, cast to its type; NULL where the cell was blank), and the
   * condition that a row changes its record. Shared by check and update so
   * "unchanged" means the same in the preview and the run.
   */
  private matchedValues(updates: Fits[], columns: ShapeColumn[]) {
    // Values are StoredValues (strings, numbers, booleans, string arrays, null), bound as parameters.
    const bindings: any[] = []
    const rowsSql = updates.map((u) => {
      bindings.push(u.ref, u.recordId)
      const cells = columns.map((c) => {
        bindings.push(u.values.get(c.ref) ?? null)
        return `?::${castOf(c.type)}`
      })
      return `(?::int, ?::bigint${cells.map((x) => `, ${x}`).join('')})`
    })
    const names = ['ref', 'id', ...columns.map((c) => `"${c.physical}"`)].join(', ')
    const changed = columns
      .map(
        (c) =>
          `(v."${c.physical}" IS NOT NULL AND v."${c.physical}" IS DISTINCT FROM t."${c.physical}")`
      )
      .join(' OR ')
    return { sql: `(VALUES ${rowsSql.join(', ')}) AS v(${names})`, bindings, changed }
  }

  /** The columns these updates write that exist physically. */
  private writtenColumns(updates: Fits[]) {
    return this.table.columns.filter(
      (c) => c.physical && updates.some((u) => (u.values.get(c.ref) ?? null) !== null)
    )
  }

  /** Which matched rows would change their record: a given cell differs from the stored value. */
  private async changedRows(updates: Fits[]): Promise<Set<number>> {
    const changed = new Set<number>()
    if (updates.length === 0 || !this.table.physical) return changed
    // A value for a column the import is about to add always changes the record.
    for (const u of updates) {
      for (const c of this.table.columns) {
        if (!c.physical && (u.values.get(c.ref) ?? null) !== null) changed.add(u.ref)
      }
    }
    const columns = this.writtenColumns(updates)
    if (columns.length === 0) return changed
    const chunkSize = Math.max(1, Math.floor(MAX_PARAMETERS / (columns.length + 2)))
    for (let i = 0; i < updates.length; i += chunkSize) {
      const {
        sql,
        bindings,
        changed: condition,
      } = this.matchedValues(updates.slice(i, i + chunkSize), columns)
      const result = await this.client().rawQuery(
        `SELECT v.ref FROM ${sql} JOIN "${DATA_SCHEMA}"."${this.table.physical}" t ON t.id = v.id WHERE ${condition}`,
        bindings
      )
      for (const r of result.rows) changed.add(Number(r.ref))
    }
    return changed
  }

  /**
   * Update the matched records the file changes, in multi-row statements:
   * each given cell replaces the stored value, a blank keeps it, the version
   * moves on, and each changed record gets a history row. Rows that would
   * change nothing are left alone (unchanged). Returns the updated refs, and
   * the rows a unique index rejected.
   */
  private async update(
    updates: Fits[],
    by: User,
    context: { importId?: number; note?: string }
  ): Promise<{ refs: Set<number>; rejected: Map<number, Problem> }> {
    const refs = new Set<number>()
    const rejected = new Map<number, Problem>()
    const columns = this.writtenColumns(updates)
    if (updates.length === 0 || columns.length === 0) return { refs, rejected }
    const now = DateTime.now().toUTC().toISO()!
    const chunkSize = Math.max(1, Math.floor(MAX_PARAMETERS / (columns.length + 2)))
    for (let i = 0; i < updates.length; i += chunkSize) {
      const chunk = updates.slice(i, i + chunkSize)
      const refused = await this.writeWithFallback(
        chunk,
        (client, rows) => this.updateRows(client, rows, columns, by, context, now),
        (written) => written.forEach((ref) => refs.add(ref))
      )
      refused.forEach((problem, ref) => rejected.set(ref, problem))
    }
    return { refs, rejected }
  }

  private async updateRows(
    client: TransactionClientContract,
    rows: Fits[],
    columns: ShapeColumn[],
    by: User,
    context: { importId?: number; note?: string },
    now: string
  ): Promise<number[]> {
    const { sql, bindings, changed } = this.matchedValues(rows, columns)
    const sets = columns
      .map((c) => `"${c.physical}" = COALESCE(v."${c.physical}", t."${c.physical}")`)
      .join(', ')
    const result = await client.rawQuery(
      `UPDATE "${DATA_SCHEMA}"."${this.table.physical}" AS t
       SET ${sets}, version = t.version + 1, updated_at = ?, updated_by = ?
       FROM ${sql}
       WHERE t.id = v.id AND (${changed})
       RETURNING v.ref, t.id, t.version`,
      [now, by.id, ...bindings]
    )
    const byRef = new Map(rows.map((u) => [u.ref, u]))
    const history = result.rows.map((r: { ref: number; id: number; version: number }) => {
      const values = byRef.get(Number(r.ref))!.values
      return {
        table_id: this.table.id,
        record_id: r.id,
        version: r.version,
        user_id: by.id,
        at: now,
        action: 'updated',
        changes: JSON.stringify(
          Object.fromEntries(
            columns
              .filter((c) => (values.get(c.ref) ?? null) !== null)
              .map((c) => [c.id, values.get(c.ref)])
          )
        ),
        note: context.note ?? (context.importId ? 'imported' : null),
      }
    })
    if (history.length) await client.insertQuery().table('record_history').multiInsert(history)
    return result.rows.map((r: { ref: number }) => Number(r.ref))
  }

  /**
   * Write rows in a savepoint (its own transaction when the store has none),
   * so a failure leaves the caller's transaction usable. When a unique index
   * rejects them (another save committed one of their values after they were
   * checked), write them one by one, each in its own savepoint; the rows it
   * still rejects come back as "already exists" (design.md §2.4).
   */
  private async writeWithFallback<T>(
    rows: Fits[],
    write: (client: TransactionClientContract, rows: Fits[]) => Promise<T>,
    done: (written: T) => void
  ): Promise<Map<number, Problem>> {
    const rejected = new Map<number, Problem>()
    try {
      done(await this.client().transaction((savepoint) => write(savepoint, rows)))
      return rejected
    } catch (error) {
      if (!this.rejectedColumn(error)) throw error
    }
    for (const row of rows) {
      try {
        done(await this.client().transaction((savepoint) => write(savepoint, [row])))
      } catch (error) {
        const column = this.rejectedColumn(error)
        if (!column) throw error
        rejected.set(row.ref, {
          column: column.name,
          ...(column.id === undefined ? {} : { columnId: column.id }),
          value: String(row.values.get(column.ref) ?? ''),
          reason: { code: 'already_exists' },
        })
      }
    }
    return rejected
  }

  /** The column whose unique index (`<table>_<column>_unique`) rejected a write, if that was the error. */
  private rejectedColumn(error: any): ShapeColumn | undefined {
    if (error?.code !== '23505') return undefined
    return this.table.columns.find(
      (c) => c.physical && error.constraint === `${this.table.physical}_${c.physical}_unique`
    )
  }

  /** Insert the rows that fit, with their history and Added record rows. */
  private async insert(
    adds: Fits[],
    by: User,
    context: { importId?: number; note?: string }
  ): Promise<{ ids: Map<number, number>; rejected: Map<number, Problem> }> {
    const ids = new Map<number, number>()
    const rejected = new Map<number, Problem>()
    if (adds.length === 0) return { ids, rejected }
    const columns: ShapeColumn[] = this.table.columns.filter((c) => c.physical)
    const now = DateTime.now().toUTC().toISO()!
    const perRow = columns.length + 4
    const chunkSize = Math.max(1, Math.floor(MAX_PARAMETERS / perRow))
    for (let i = 0; i < adds.length; i += chunkSize) {
      const refused = await this.writeWithFallback(
        adds.slice(i, i + chunkSize),
        (client, rows) => this.insertRows(client, rows, columns, by, context, now),
        (written) => written.forEach((id, ref) => ids.set(ref, id))
      )
      refused.forEach((problem, ref) => rejected.set(ref, problem))
    }
    return { ids, rejected }
  }

  private async insertRows(
    client: TransactionClientContract,
    chunk: Fits[],
    columns: ShapeColumn[],
    by: User,
    context: { importId?: number; note?: string },
    now: string
  ): Promise<Map<number, number>> {
    const ids = new Map<number, number>()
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
    return ids
  }
}
