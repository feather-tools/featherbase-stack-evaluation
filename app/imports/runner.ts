/**
 * The import run, in the worker (design.md §2.3, "Inside run"):
 *  1. claim the run (autocommit);
 *  2. one transaction; the per-table advisory lock;
 *  3. (existing tables: metadata FOR SHARE, slice 5);
 *  4. load the file and rebuild the plan from the stored choices;
 *  5. read every cell (no writes); the rules are decided per batch by save;
 *  6. DDL: create the table;
 *  7. write in batches, reporting progress (autocommit) after each;
 *  8. the final statement sets the Import's status and counts;
 *  9. commit.
 * Anything thrown rolls everything back; the job marks the import Interrupted.
 */
import { inject } from '@adonisjs/core'
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import Import from '#models/import'
import ImportColumn from '#models/import_column'
import Module from '#models/module'
import ModulePolicy from '#policies/module_policy'
import { actorById } from '#access/actor'
import { RecordStore } from '#records/record_store'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { loadLinkIndexes } from '#records/link_index'
import { TableCatalog, TableNameTaken } from '#tables/table_catalog'
import type { ColumnOverride } from '#shared/review'
import { openWorkbook } from './workbook.js'
import { columnNames, splitRows } from './header_finder.js'
import { planColumns, rowWrites } from './column_planner.js'
import { ImportCheckpoints } from './checkpoints.js'
import { ImportStopped } from './exceptions.js'
import { claimRun, markInterrupted, reportProgress, SECOND_DELIVERY } from './status.js'

export const BATCH_SIZE = 1000
/** Advisory lock keys: (namespace, id). Existing tables use their id (slice 5). */
const NEW_TABLE_LOCK = 2

function overridesFrom(columns: ImportColumn[]): Record<string, ColumnOverride> {
  return Object.fromEntries(
    columns.map((c) => [
      String(c.position),
      {
        skip: c.action === 'skipped',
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
      } satisfies ColumnOverride,
    ])
  )
}

@inject()
export class ImportRunner {
  constructor(private checkpoints: ImportCheckpoints) {}

  async run(importId: number) {
    if (!(await claimRun(importId))) {
      await markInterrupted(importId, SECOND_DELIVERY)
      return
    }
    const imp = await Import.query()
      .where('id', importId)
      .preload('columns', (q) => q.orderBy('position'))
      .firstOrFail()
    const actor = await actorById(imp.createdBy)

    const bytes = Buffer.from(await drive.use().getBytes(imp.originalFileKey))
    const workbook = openWorkbook(bytes, imp.fileName)
    const rows = workbook.rows(imp.sheet ?? workbook.defaultSheet)
    const { header, data, width } = splitRows(rows, imp.headerRow)
    const overrides = overridesFrom(imp.columns)

    await db.transaction(async (trx) => {
      await trx.rawQuery('SELECT pg_advisory_xact_lock(?, hashtext(?))', [
        NEW_TABLE_LOCK,
        `${imp.moduleId}:${imp.tableName.toLowerCase()}`,
      ])
      // Links are read against the linked tables as they are now, inside the transaction.
      const linked = imp.columns.filter((c) => c.linkToTableId).map((c) => c.linkToTableId!)
      const columns = planColumns({
        upload: { memo: new Map() },
        rowsKey: 'run',
        data,
        names: columnNames(header, width),
        overrides,
        me: imp.personSettings,
        links: await loadLinkIndexes(linked, trx),
      })
      const writes = rowWrites(columns, data)
      const module = await Module.findOrFail(imp.moduleId, { client: trx })
      if (await actor.bouncer.with(ModulePolicy).denies('createTables', module)) {
        throw new ImportStopped(`Stopped: you can no longer create tables in ${module.name}.`)
      }

      let shape
      try {
        shape = await TableCatalog.createTable(trx, {
          moduleId: module.id,
          moduleName: module.name,
          name: imp.tableName,
          ownerId: actor.user.id,
          columns: columns.filter((c) => !c.skip).map((c) => c.column),
          keyRef: columns.find((c) => !c.skip && c.key)?.column.ref ?? null,
        })
      } catch (error) {
        if (error instanceof TableNameTaken) throw new ImportStopped(`Stopped: ${error.message}`)
        throw error
      }

      const store = RecordStore.for(shape, trx)
      const rowsByNumber = new Map(data.map((r) => [r.rowNumber, r]))
      // A planned column's ref is "p<file position>".
      const columnIds = new Map(shape.columns.map((c) => [Number(c.ref.slice(1)), c.id!]))
      let processed = 0
      let added = 0
      const failing: number[] = []
      for (let i = 0; i < writes.length; i += BATCH_SIZE) {
        const batch = writes.slice(i, i + BATCH_SIZE)
        const results = await store.save(batch, actor.user, { importId })
        added += results.filter((r) => r.result === 'added').length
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
        await reportProgress(importId, processed)
        await this.checkpoints.afterBatch(importId, processed)
      }

      const previewFailing = new Set(imp.previewFailingRows)
      const moreToFix = failing.filter((row) => !previewFailing.has(row)).length

      for (const column of shape.columns) {
        // A planned column's ref is "p<file position>".
        await trx
          .from('import_columns')
          .where({ import_id: importId, position: Number(column.ref.slice(1)) })
          .update({ column_id: column.id })
      }
      // The only statement in this transaction that touches the Import row [R1].
      await trx.from('imports').where('id', importId).update({
        status: 'done',
        table_id: shape.id,
        created_table: true,
        added,
        sent_to_fix: failing.length,
        more_to_fix: moreToFix,
        processed_rows: processed,
        progress_note: null,
        progress_at: new Date(),
        updated_at: new Date(),
      })
    })
  }
}
