/**
 * ImportHistory (design.md §2.7): every import's history line, kept
 * forever, on the table's Imports tab and the app's Imports page, and the
 * original file, and undo [R8].
 */
import drive from '@adonisjs/drive/services/main'
import db from '@adonisjs/lucid/services/db'
import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import { RecordStore } from '#records/record_store'
import { TableCatalog } from '#tables/table_catalog'
import { lockTable, waitBriefly } from '#tables/table_lock'
import { TableBusy } from '#tables/exceptions'
import { columnGone, plural } from '#shared/messages'
import { RunAgainRefused, UndoRefused } from './exceptions.js'
import { sweepStalledImports } from './sweep.js'
import { isQueued } from './queued.js'
import { storeBytes } from './uploads.js'
import ImportJob from '#jobs/import_job'
import type { Actor } from '#access/actor'
import Import from '#models/import'
import DataTable from '#models/data_table'
import ImportPolicy from '#policies/import_policy'
import TablePolicy from '#policies/table_policy'
import type { ImportLine } from '#shared/history'

const STATUS: Record<Import['status'], ImportLine['status']> = {
  importing: 'Importing',
  done: 'Done',
  interrupted: 'Interrupted',
  undone: 'Undone',
}

const n = (value: number) => value.toLocaleString('en-US')

/** "2 added · 8 updated · 3 unchanged · 1 sent to Rows to fix", once the run has finished. */
function countsOf(imp: Import): string {
  if (imp.status !== 'done' && imp.status !== 'undone') return ''
  const parts = [
    imp.added || (!imp.updated && !imp.unchanged) ? `${n(imp.added)} added` : null,
    imp.updated ? `${n(imp.updated)} updated` : null,
    imp.unchanged ? `${n(imp.unchanged)} unchanged` : null,
    imp.sentToFix ? `${n(imp.sentToFix)} sent to Rows to fix` : null,
  ]
  return parts.filter(Boolean).join(' · ')
}

/** "4 of 18 left to fix", while any of an import's waiting rows are open. */
function shareOf(share: { sent: number; open: number } | undefined): string | null {
  if (!share || share.open === 0) return null
  return `${n(share.open)} of ${n(share.sent)} left to fix`
}

export class ImportHistory {
  /** The history lines of one table, or of every table (the app's Imports page), newest first. */
  static async lines(actor: Actor, scope: { tableId: number } | 'all'): Promise<ImportLine[]> {
    // An import whose worker died shows as stopped as soon as anyone looks.
    await sweepStalledImports()
    const query = Import.query().preload('creator').preload('undoer').orderBy('id', 'desc')
    if (scope !== 'all') query.where('table_id', scope.tableId)
    const imports = await query
    const tableIds = [...new Set(imports.map((i) => i.tableId).filter((id) => id !== null))]
    const tables = new Map(
      (tableIds.length ? await DataTable.query().whereIn('id', tableIds as number[]) : []).map(
        (t) => [t.id, t]
      )
    )
    // Each import's share of Rows to fix [R4: the persisted status]: sent, and still open.
    const shares = new Map<number, { sent: number; open: number }>()
    if (imports.length) {
      const counted = await db
        .from('rows_to_fix')
        .whereIn(
          'import_id',
          imports.map((i) => i.id)
        )
        .groupBy('import_id')
        .select('import_id')
        .count('* as sent')
        .select(db.raw("count(*) filter (where status = 'open') as open"))
      for (const c of counted) {
        shares.set(c.import_id, { sent: Number(c.sent), open: Number(c.open) })
      }
    }
    const policy = actor.bouncer.with(ImportPolicy)
    const lines: ImportLine[] = []
    for (const imp of imports) {
      const table = imp.tableId ? (tables.get(imp.tableId) ?? null) : null
      lines.push({
        id: imp.id,
        fileName: imp.fileName,
        tableName: table?.name ?? imp.tableName,
        tableId: imp.tableId,
        // Only an import that had a table can have lost it.
        tableRemoved:
          (imp.destination === 'existing' || imp.createdTable) &&
          (!table || table.deletedAt !== null),
        createdBy: imp.creator.displayName,
        createdAt: imp.createdAt.toISO()!,
        status: isQueued(imp) ? 'Queued' : STATUS[imp.status],
        counts: countsOf(imp),
        leftToFix: shareOf(shares.get(imp.id)),
        stopReason: imp.status === 'interrupted' ? imp.stopReason : null,
        importInto: await ImportHistory.importIntoOf(actor, imp),
        undone:
          imp.status === 'undone' && imp.undoneAt
            ? { by: imp.undoer?.displayName ?? 'Someone', at: imp.undoneAt.toISO()! }
            : null,
        can: {
          download: await policy.allows('download', imp, table),
          undo: imp.status === 'done' && (await policy.allows('undo', imp, table)),
          runAgain: await ImportHistory.canRunAgain(actor, imp),
        },
      })
    }
    return lines
  }

  /** The table that took a new-table import's name since it was started, if one has it now. */
  private static async nameTakenBy(imp: Import) {
    if (imp.status !== 'interrupted' || imp.destination !== 'new') return null
    const query = DataTable.query()
      .where('module_id', imp.moduleId)
      .whereNull('deleted_at')
      .whereRaw('lower(name) = lower(?)', [imp.tableName])
    // The import's own table doesn't take its name.
    if (imp.tableId) query.whereNot('id', imp.tableId)
    return query.first()
  }

  /**
   * "Someone took the name first": an interrupted new-table import whose
   * name is now another table's offers "Import into <it>" to anyone who can
   * view that table (V13); nothing about it is shown to others.
   */
  static async importIntoOf(actor: Actor, imp: Import) {
    const taken = await ImportHistory.nameTakenBy(imp)
    if (!taken || (await actor.bouncer.with(TablePolicy).denies('view', taken))) return null
    return { tableId: taken.id, name: taken.name }
  }

  /** Run again, unless the name it would create is taken now: it would only fail the same way. */
  static async canRunAgain(actor: Actor, imp: Import) {
    if (imp.status !== 'interrupted') return false
    if (await ImportHistory.nameTakenBy(imp)) return false
    return actor.bouncer.with(ImportPolicy).allows('runAgain', imp)
  }

  /**
   * "Import into <table>": the stored file becomes a new upload of mine, and
   * the wizard opens on it with that table as the destination.
   */
  static async importInto(actor: Actor, importId: number) {
    const imp = await Import.findOrFail(importId)
    const into = await ImportHistory.importIntoOf(actor, imp)
    if (!into) throw new RunAgainRefused('There is no table to import this file into.')
    const bytes = Buffer.from(await drive.use().getBytes(imp.originalFileKey))
    const { uploadId } = await storeBytes(actor.user.id, imp.fileName, bytes, imp.contentType)
    return { url: `/modules/${imp.moduleId}/import?upload=${uploadId}&into=${into.tableId}` }
  }

  /** The original file, exactly as uploaded, for people who can edit the table. */
  static async download(actor: Actor, importId: number) {
    const imp = await Import.findOrFail(importId)
    const table = imp.tableId ? await DataTable.find(imp.tableId) : null
    await actor.bouncer.with(ImportPolicy).authorize('download', imp, table)
    const bytes = Buffer.from(await drive.use().getBytes(imp.originalFileKey))
    return { bytes, fileName: imp.fileName, contentType: imp.contentType }
  }

  /**
   * What undo will do, before I confirm: what it removes, who changed those
   * rows since, what it can't reverse, and whether it is blocked (Q18).
   */
  static async undoWarning(actor: Actor, importId: number) {
    const { imp, table } = await ImportHistory.undoable(actor, importId)
    return ImportHistory.describeUndo(imp, table, db.connection())
  }

  /**
   * Undo an import [R8], in one transaction: the Import row FOR UPDATE
   * (refused unless it is done), then the table to the trash (an import
   * that created it) or its added rows removed (refused while rows link to
   * them, Q18), its open waiting rows discarded with "import undone", and
   * the Import marked undone. Rows it updated and columns it added stay.
   */
  static async undo(actor: Actor, importId: number): Promise<{ tableRemoved: boolean }> {
    const { table } = await ImportHistory.undoable(actor, importId)
    return db.transaction(async (trx) => {
      // First in the lock order: the table's import lock. While an import into
      // the table runs, undo waits a few seconds, then says so.
      if (table) {
        await waitBriefly(trx)
        try {
          await lockTable(trx, table.id)
        } catch (error: any) {
          if (error?.code === '55P03') throw new TableBusy(table.name)
          throw error
        }
        await trx.rawQuery('SET LOCAL lock_timeout = 0')
      }
      const imp = await Import.query({ client: trx })
        .where('id', importId)
        .forUpdate()
        .firstOrFail()
      if (imp.status !== 'done') throw new UndoRefused(ImportHistory.notDone(imp))
      if (imp.createdTable) {
        if (table) {
          const shape = await TableCatalog.shape(table, trx)
          const linked = await RecordStore.for(shape, trx).linkedFromOtherTables()
          if (linked.length) throw new UndoRefused(linkLines(linked)[0])
          await TableCatalog.trash(table, actor.user.id, trx)
        }
      } else if (table) {
        const added = await ImportHistory.addedIds(imp.id, trx)
        const shape = await TableCatalog.shape(table, trx)
        const result = await RecordStore.for(shape, trx).remove(added, actor.user, 'import undone')
        if ('linkedFrom' in result) throw new UndoRefused(linkLines(result.linkedFrom)[0])
      }
      // A table sent to the trash keeps its Rows to fix, which come back with it.
      if (!imp.createdTable)
        await trx
          .from('rows_to_fix')
          .where({ import_id: imp.id, status: 'open' })
          .update({
            status: 'discarded',
            discarded_reason: 'import undone',
            updated_at: new Date(),
            version: db.raw('version + 1'),
          })
      await trx.from('imports').where('id', imp.id).update({
        status: 'undone',
        undone_by: actor.user.id,
        undone_at: new Date(),
        updated_at: new Date(),
      })
      return { tableRemoved: imp.createdTable }
    })
  }

  /**
   * Run an interrupted import again [R1a], from its stored file with the
   * same choices, as the next attempt. One statement claims it, so a double
   * click can't start two runs.
   */
  static async runAgain(actor: Actor, importId: number) {
    const imp = await Import.query()
      .where('id', importId)
      .preload('columns', (q) => q.orderBy('position'))
      .firstOrFail()
    await actor.bouncer.with(ImportPolicy).authorize('runAgain', imp)
    // A column it mapped into is gone: it can't run as it was chosen.
    if (imp.destination === 'existing') {
      const table = imp.tableId ? await DataTable.find(imp.tableId) : null
      const gone = imp.columns.find((c) => c.action === 'mapped' && c.columnId === null)
      if (gone) {
        throw new RunAgainRefused(
          columnGone(gone.name ?? gone.header, table?.name ?? imp.tableName)
        )
      }
    }
    const claimed = await db.rawQuery(
      `UPDATE imports SET status = 'importing', attempt = attempt + 1, started_at = NULL,
         heartbeat_at = NULL, progress_at = NULL, progress_note = NULL, stop_reason = NULL,
         processed_rows = 0, updated_at = now()
       WHERE id = ? AND status = 'interrupted' RETURNING attempt`,
      [importId]
    )
    const next = claimed.rows[0] as { attempt: number } | undefined
    if (!next) throw new RunAgainRefused()
    await ImportJob.dispatch({ importId, attempt: next.attempt }).dedup({
      id: `import:${importId}:${next.attempt}`,
    })
  }

  private static async undoable(actor: Actor, importId: number) {
    const imp = await Import.findOrFail(importId)
    const table = imp.tableId ? await DataTable.find(imp.tableId) : null
    await actor.bouncer.with(ImportPolicy).authorize('undo', imp, table)
    if (imp.status !== 'done') throw new UndoRefused(ImportHistory.notDone(imp))
    return { imp, table }
  }

  private static notDone(imp: Import) {
    return imp.status === 'undone'
      ? 'This import has already been undone.'
      : 'Only an import that has finished can be undone.'
  }

  private static async addedIds(importId: number, client: QueryClientContract) {
    const rows = await client.from('import_added_records').where('import_id', importId)
    return rows.map((r) => Number(r.record_id))
  }

  private static async describeUndo(
    imp: Import,
    table: DataTable | null,
    client: QueryClientContract
  ) {
    const lines: string[] = []
    let blocked = false
    if (!table) return { lines: ['The table is gone; undo only marks the import undone.'], blocked }
    // Who changed the rows since: everyone but the importer, earliest first,
    // and how many distinct rows they changed between them.
    const changedSince = async (recordIds?: number[]) => {
      const changes = client
        .from('record_history')
        .where('record_history.table_id', table.id)
        .whereNot('record_history.user_id', imp.createdBy)
        .whereIn('record_history.action', ['added', 'updated'])
        .where('record_history.at', '>=', imp.createdAt.toJSDate())
      if (recordIds) changes.whereIn('record_history.record_id', recordIds)
      const people = (await changes
        .clone()
        .join('users', 'users.id', 'record_history.user_id')
        .groupBy('users.id', 'users.full_name', 'users.email')
        .select('users.full_name', 'users.email')
        .min('record_history.id as first')
        .orderBy('first')) as { full_name: string | null; email: string }[]
      const [rows] = await changes.clone().countDistinct('record_history.record_id as n')
      return { names: people.map((p) => p.full_name ?? p.email), rows: Number(rows.n) }
    }
    if (imp.createdTable) {
      // V14: rows of other tables linking to this table's rows block the undo.
      const shape = await TableCatalog.shape(table, client)
      const linked = await RecordStore.for(shape, client).linkedFromOtherTables()
      if (linked.length) {
        blocked = true
        lines.push(...linkLines(linked))
      }
      const [count] = await client.from(`data.t_${table.id}`).count('* as n')
      lines.push(`This removes ${table.name} and its ${plural(Number(count.n), 'row', 'rows')}.`)
      const since = await changedSince()
      if (since.names.length) {
        lines.push(`${peopleText(since.names)} changed ${plural(since.rows, 'row', 'rows')} since.`)
      }
    } else {
      const added = await ImportHistory.addedIds(imp.id, client)
      lines.push(
        added.length
          ? `This removes the ${plural(added.length, 'row', 'rows')} it added.`
          : 'It added no rows, so nothing is removed.'
      )
      if (imp.updated) {
        lines.push(
          `${plural(imp.updated, 'row was', 'rows were')} updated; undo can't restore ${imp.updated === 1 ? 'its' : 'their'} old values.`
        )
      }
      if (added.length) {
        const since = await changedSince(added)
        if (since.names.length) {
          lines.push(
            `${peopleText(since.names)} changed ${since.rows} of the ${plural(added.length, 'added row', 'added rows')} since.`
          )
        }
        const shape = await TableCatalog.shape(table, client)
        const linked = await RecordStore.for(shape, client).linkedFrom(added)
        if (linked.length) {
          blocked = true
          lines.push(...linkLines(linked))
        }
      }
    }
    const [waiting] = await client
      .from('rows_to_fix')
      .where({ import_id: imp.id, status: 'open' })
      .count('* as n')
    if (Number(waiting.n)) {
      lines.push(
        `${plural(Number(waiting.n), 'row waiting', 'rows waiting')} in Rows to fix ${Number(waiting.n) === 1 ? 'is' : 'are'} discarded.`
      )
    }
    return { lines, blocked }
  }
}

/** "3 rows of Orders link to rows this import added." (Q18), one per linking table. */
function linkLines(linked: { table: string; rows: number }[]) {
  return linked.map(
    (l) =>
      `${plural(l.rows, 'row', 'rows')} of ${l.table} ${l.rows === 1 ? 'links' : 'link'} to rows this import added.`
  )
}

/** "Sam", "Sam and Asha", "Sam, Asha and 1 other", "Sam, Asha and 2 others". */
function peopleText(names: string[]) {
  if (names.length <= 1) return names[0] ?? 'Someone'
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  const others = names.length - 2
  return `${names[0]}, ${names[1]} and ${plural(others, 'other', 'others')}`
}
