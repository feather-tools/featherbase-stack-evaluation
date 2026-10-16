/**
 * The import run, in the worker (design.md §2.3, "Inside run"):
 *  1. claim the run (autocommit);
 *  2. one transaction; the per-table advisory lock;
 *  3. an existing table: its metadata row FOR SHARE, and its columns now;
 *  4. load the file and rebuild the plan from the stored choices; stop if a
 *     mapped column was removed or retyped since the preview [R3];
 *  5. read every cell (no writes); the rules are decided per batch by save;
 *  6. DDL: create the table, or add the columns the import adds;
 *  7. write in batches, reporting progress (autocommit) after each;
 *  8. the final statement sets the Import's status and counts;
 *  9. commit.
 * Anything thrown rolls everything back; the job marks the import Interrupted.
 */
import { inject } from '@adonisjs/core'
import env from '#start/env'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import Import from '#models/import'
import Module from '#models/module'
import ModulePolicy from '#policies/module_policy'
import { actorById } from '#access/actor'
import { RecordStore } from '#records/record_store'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { loadLinkIndexes } from '#records/link_index'
import { TableCatalog, TableNameTaken } from '#tables/table_catalog'
import { lockNewTable, lockTable, tryLockNewTable, tryLockTable } from '#tables/table_lock'
import type { ColumnOverride } from '#shared/review'
import { openWorkbook } from './workbook.js'
import { columnNames, splitRows } from './header_finder.js'
import { planColumns, planMapping, rowWrites, type PlannedColumn } from './column_planner.js'
import TablePolicy from '#policies/table_policy'
import { allows } from '#access/write_rights'
import type { SheetRow } from './workbook.js'
import DataTable from '#models/data_table'
import type { TableShape } from '#tables/types'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { Actor } from '#access/actor'
import { ImportCheckpoints } from './checkpoints.js'
import { ImportStopped } from './exceptions.js'
import { columnGone } from '#shared/messages'
import { WAITING_NOTE } from './queued.js'
import {
  claimRun,
  heartbeat,
  markInterrupted,
  reportProgress,
  SECOND_DELIVERY,
  UNEXPECTED_FAILURE,
} from './status.js'

export const BATCH_SIZE = 1000
/** How often a running worker says it is alive (the sweep waits 30 s). */
export const HEARTBEAT_EVERY_MS = env.get('IMPORT_HEARTBEAT_MS') ?? 5000

/** My choices for each file column, as the Import columns kept them. */
function overridesFrom(imp: Import): Record<string, ColumnOverride> {
  const existing = imp.destination === 'existing'
  return Object.fromEntries(
    imp.columns.map((c) => [
      String(c.position),
      {
        skip: c.action === 'skipped',
        ...(existing
          ? { mapTo: c.action === 'mapped' ? c.columnId! : c.action === 'added' ? 'add' : 'skip' }
          : {}),
        name: c.name ?? undefined,
        type: c.type ?? undefined,
        required: c.required,
        unique: c.unique,
        key: c.key,
        linkTableId: c.linkToTableId ?? undefined,
        decimalPlaces: c.decimalPlaces ?? undefined,
        currency: c.currency ?? undefined,
        dateOrder: c.dateOrder ?? undefined,
        timeZone: c.timeZone ?? undefined,
        phoneCountry: c.phoneCountry ?? undefined,
        percentReading: c.percentReading ?? undefined,
        keepAsWritten: c.keptAsWritten,
        timePrecision: (c.timePrecision as ColumnOverride['timePrecision']) ?? undefined,
      } satisfies ColumnOverride,
    ])
  )
}

/** The rows from the file, and how to read them. */
type Source = {
  data: SheetRow[]
  names: string[]
  overrides: Record<string, ColumnOverride>
}

/** Where the rows go, ready for writing: the table, each row's write, and file position → column id. */
type Destination = {
  shape: TableShape
  writes: ReturnType<typeof rowWrites>
  columnIds: Map<number, number>
  createdTable: boolean
}

/** File position → the table column each kept file column went into. */
function columnIdsOf(columns: PlannedColumn[], shape: TableShape) {
  const ids = new Map<number, number>()
  for (const planned of columns.filter((c) => !c.skip)) {
    const column = shape.columns.find((c) => c.ref === planned.column.ref)
    if (column?.id) ids.set(planned.position, column.id)
  }
  return ids
}

@inject()
export class ImportRunner {
  constructor(private checkpoints: ImportCheckpoints) {}

  /**
   * Run one attempt of an import. Anything that fails marks this attempt
   * Interrupted (and rethrows, for the queue's log); a run whose import was
   * marked Interrupted meanwhile, or replaced by a newer attempt, commits
   * nothing.
   */
  async run(importId: number, attempt = 1) {
    if (!(await claimRun(importId, attempt))) {
      await markInterrupted(importId, SECOND_DELIVERY, attempt)
      return
    }
    // "This worker is alive", while it runs, even inside a slow batch.
    const beat = setInterval(() => {
      heartbeat(importId, attempt).catch(() => {})
    }, HEARTBEAT_EVERY_MS)
    try {
      await this.runClaimed(importId, attempt)
    } catch (error: any) {
      await markInterrupted(
        importId,
        error instanceof ImportStopped ? error.message : UNEXPECTED_FAILURE,
        attempt
      )
      error.importMarked = true
      throw error
    } finally {
      clearInterval(beat)
    }
  }

  private async runClaimed(importId: number, attempt: number) {
    const imp = await Import.query()
      .where('id', importId)
      .preload('columns', (q) => q.orderBy('position'))
      .firstOrFail()
    const actor = await actorById(imp.createdBy)

    const bytes = Buffer.from(await drive.use().getBytes(imp.originalFileKey))
    const workbook = openWorkbook(bytes, imp.fileName)
    const rows = workbook.rows(imp.sheet ?? workbook.defaultSheet)
    const { header, data, width } = splitRows(rows, imp.headerRow)
    const source: Source = {
      data,
      names: columnNames(header, width),
      overrides: overridesFrom(imp),
    }

    await db.transaction(async (trx) => {
      const { shape, writes, columnIds, createdTable } =
        imp.destination === 'existing'
          ? await this.intoExistingTable(trx, imp, actor, source, attempt)
          : await this.intoNewTable(trx, imp, actor, source, attempt)

      const store = RecordStore.for(shape, trx)
      const rowsByNumber = new Map(data.map((r) => [r.rowNumber, r]))
      let processed = 0
      let added = 0
      let updated = 0
      let unchanged = 0
      const failing: number[] = []
      for (let i = 0; i < writes.length; i += BATCH_SIZE) {
        const batch = writes.slice(i, i + BATCH_SIZE)
        const results = await store.save(batch, actor.user, { importId })
        added += results.filter((r) => r.result === 'added').length
        updated += results.filter((r) => r.result === 'updated').length
        unchanged += results.filter((r) => r.result === 'unchanged').length
        const waiting = results.filter((r) => r.result === 'problems')
        failing.push(...waiting.map((r) => r.ref))
        await RowsToFix.hold(trx, {
          tableId: shape.id!,
          importId,
          outcomes: waiting,
          rows: rowsByNumber,
          columnIds,
        })
        processed += batch.length
        await reportProgress(importId, attempt, processed)
        await this.checkpoints.afterBatch(importId, processed)
      }

      const previewFailing = new Set(imp.previewFailingRows)
      const moreToFix = failing.filter((row) => !previewFailing.has(row)).length

      for (const [position, columnId] of columnIds) {
        await trx
          .from('import_columns')
          .where({ import_id: importId, position })
          .update({ column_id: columnId })
      }
      // The only statement in this transaction that touches the Import row
      // [R1]. It counts only for this attempt, still importing: a worker that
      // wakes up after its import was marked Interrupted (or run again)
      // finds nothing to update, and everything rolls back.
      const finished = await trx
        .from('imports')
        .where({ id: importId, status: 'importing', attempt })
        .update(
          {
            status: 'done',
            table_id: shape.id,
            created_table: createdTable,
            added,
            updated,
            unchanged,
            sent_to_fix: failing.length,
            more_to_fix: moreToFix,
            processed_rows: processed,
            progress_note: null,
            progress_at: new Date(),
            updated_at: new Date(),
          },
          ['id']
        )
      if (finished.length === 0) {
        throw new ImportStopped('Stopped: this run was stopped while it ran. Nothing was saved.')
      }
    })
  }

  /** A new table: plan the columns from the stored choices, then create it (DDL last). */
  private async intoNewTable(
    trx: TransactionClientContract,
    imp: Import,
    actor: Actor,
    source: Source,
    attempt: number
  ): Promise<Destination> {
    // [O1], H8: while another run holds the new table's name, say so while waiting.
    if (!(await tryLockNewTable(trx, imp.moduleId, imp.tableName))) {
      await reportProgress(imp.id, attempt, 0, `${WAITING_NOTE} ${imp.tableName} to finish`)
      await lockNewTable(trx, imp.moduleId, imp.tableName)
      await reportProgress(imp.id, attempt, 0)
    }
    // Links are read against the linked tables as they are now, inside the transaction.
    const linked = imp.columns.filter((c) => c.linkToTableId).map((c) => c.linkToTableId!)
    const columns = planColumns({
      upload: { memo: new Map() },
      rowsKey: 'run',
      ...source,
      me: imp.personSettings,
      links: await loadLinkIndexes(linked, trx),
    })
    const writes = rowWrites(columns, source.data)
    const module = await Module.findOrFail(imp.moduleId, { client: trx })
    if (await actor.bouncer.with(ModulePolicy).denies('createTables', module)) {
      throw new ImportStopped(`Stopped: you can no longer create tables in ${module.name}.`)
    }
    let shape: TableShape
    try {
      shape = await TableCatalog.createTable(trx, {
        moduleId: module.id,
        moduleName: module.name,
        name: imp.tableName,
        ownerId: actor.user.id,
        columns: columns.filter((c) => !c.skip).map((c) => c.column),
        keyRef: columns.find((c) => !c.skip && c.key)?.column.ref ?? null,
        displayRef: imp.displayPosition ? `p${imp.displayPosition}` : null,
      })
    } catch (error) {
      if (error instanceof TableNameTaken) throw new ImportStopped(error.message)
      throw error
    }
    return { shape, writes, columnIds: columnIdsOf(columns, shape), createdTable: true }
  }

  /**
   * An existing table: lock it, take its metadata row FOR SHARE (a column
   * change waits for this import, and this import for it), check that the
   * mapped columns are still there as they were [R3], then add the columns
   * the import adds (DDL last).
   */
  private async intoExistingTable(
    trx: TransactionClientContract,
    imp: Import,
    actor: Actor,
    source: Source,
    attempt: number
  ): Promise<Destination> {
    // [O1]: when another import into the table holds it, say so while waiting.
    if (!(await tryLockTable(trx, imp.tableId!))) {
      await reportProgress(imp.id, attempt, 0, `${WAITING_NOTE} ${imp.tableName} to finish`)
      await lockTable(trx, imp.tableId!)
      await reportProgress(imp.id, attempt, 0)
    }
    const table = await DataTable.query({ client: trx })
      .where('id', imp.tableId!)
      .whereNull('deleted_at')
      .forShare()
      .first()
    if (!table) throw new ImportStopped(`Stopped: ${imp.tableName} was removed after the preview.`)
    // Rights are checked again at run time: only what I could do by hand.
    const tables = actor.bouncer.with(TablePolicy)
    const canAdd = await tables.allows('addRecords', table)
    const canEdit = await tables.allows('editRecords', table)
    if (!allows({ add: canAdd, edit: canEdit }, imp.mode)) {
      throw new ImportStopped(
        `Stopped: you can no longer ${imp.mode === 'add' ? 'add' : 'edit'} records in ${table.name}.`
      )
    }
    const canAddColumns = await tables.allows('changeColumns', table)
    if (imp.columns.some((c) => c.action === 'added') && !canAddColumns) {
      throw new ImportStopped(`Stopped: you can no longer change the columns of ${table.name}.`)
    }
    const shape = await TableCatalog.shape(table, trx)
    for (const chosen of imp.columns.filter((c) => c.action === 'mapped')) {
      const now = shape.columns.find((c) => c.id === chosen.columnId)
      if (!now) throw new ImportStopped(columnGone(chosen.name ?? chosen.header, table.name))
      if (now.type !== chosen.type) {
        throw new ImportStopped(
          `Stopped: the column ${chosen.name} in ${table.name} changed type after the preview.`
        )
      }
    }
    const linked = [
      ...imp.columns.filter((c) => c.linkToTableId).map((c) => c.linkToTableId!),
      ...shape.columns.filter((c) => c.linkTableId).map((c) => c.linkTableId!),
    ]
    const columns = planMapping({
      upload: { memo: new Map() },
      rowsKey: 'run',
      ...source,
      me: imp.personSettings,
      links: await loadLinkIndexes(linked, trx),
      table: shape,
      canAddColumns,
    })
    const writes = rowWrites(
      columns,
      source.data,
      imp.mode,
      imp.matchColumnId ? `c${imp.matchColumnId}` : undefined
    )
    const finalShape: TableShape = { ...shape, columns: [...shape.columns] }
    for (const added of columns.filter((c) => c.mapTo === 'add')) {
      finalShape.columns.push(await TableCatalog.addColumn(trx, shape, added.column))
    }
    return {
      shape: finalShape,
      writes,
      columnIds: columnIdsOf(columns, finalShape),
      createdTable: false,
    }
  }
}
