// Import history and undo (See past imports; Undo an import; Each import's share). Every line is
// kept forever, even after its table is removed; undo removes what the import added.
import { aliasedTable, and, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  leftToFix, n, progressText, summaryCounts, UNDO, whenText,
} from '../../shared/wording'
import { rightsOn, type Actor } from '../access'
import type { Db, Executor } from '../db/client'
import { addedRecords, columns, importProgress, imports, recordHistory, rowsToFix, storedFiles, tables, user } from '../db/schema'
import { findLiveTableByName, getDesign, inTableTransaction, physicalColumn, physicalName, trashTable } from '../designs'
import { Forbidden, NotFound, Refused } from '../errors'
import { importableTables } from './destinations'
import { mayDownload, mayRunAgain, mayUndo } from './rules'
import { changeWaitingRows } from '../rows-to-fix'

const undoer = aliasedTable(user, 'undoer')

const lineQuery = (db: Executor) => db.select({
  imp: imports, progress: importProgress, by: user.name, undoneBy: undoer.name, trashedAt: tables.trashedAt, ownerId: tables.ownerId,
  open: sql<number>`(select count(*)::int from ${rowsToFix} where ${rowsToFix.importId} = ${imports.id} and ${rowsToFix.status} = 'open')`,
}).from(imports)
  .leftJoin(importProgress, eq(importProgress.importId, imports.id))
  .leftJoin(user, eq(user.id, imports.createdBy))
  .leftJoin(undoer, eq(undoer.id, imports.undoneBy))
  .leftJoin(tables, eq(tables.id, imports.tableId))

type LineRow = Awaited<ReturnType<ReturnType<typeof lineQuery>['where']>>[number]

/** A worker that stopped writing its liveness tick for this long is known dead (design.md §4). */
export const STALE_MS = 10_000

async function lineView(db: Executor, row: LineRow, actor: Actor, timeZone: string) {
  const { imp, progress } = row
  const rights = imp.tableId !== null && !row.trashedAt ? await rightsOn(db, actor, imp.tableId) : null
  const queued = imp.status === 'importing' && !progress?.startedAt
  // a running import whose worker stopped ticking is shown as stopped at once (the sweep then records it)
  const dead = Boolean(imp.status === 'importing' && progress?.startedAt && Date.now() - progress.updatedAt.getTime() > STALE_MS)
  const status = (dead ? 'interrupted' : imp.status) as 'importing' | 'done' | 'interrupted' | 'undone'
  const extra = imp.sentToFix - imp.previewedToFix
  return {
    id: imp.id,
    status,
    statusText: queued ? 'Queued' : status === 'importing' ? 'Importing' : status === 'done' ? 'Done' : status === 'interrupted' ? 'Interrupted' : 'Undone',
    fileName: imp.fileName,
    tableId: imp.tableId,
    tableName: imp.tableName,
    tableRemoved: Boolean(row.trashedAt) || (imp.tableId === null && imp.status !== 'interrupted' && imp.status !== 'importing'),
    tableText: row.trashedAt ? `${imp.tableName} (table removed)` : imp.tableName,
    createdTable: imp.createdTable,
    by: row.by,
    at: imp.createdAt.toISOString(),
    atText: whenText(imp.createdAt, timeZone),
    counts: { added: imp.added, updated: imp.updated, unchanged: imp.unchanged, sentToFix: imp.sentToFix },
    summary: imp.status === 'done' || imp.status === 'undone' ? summaryCounts(imp) : null,
    // The table changed after the preview (Q10: only when more rows went to Rows to fix)
    changedSincePreview: imp.status === 'done' && extra > 0 ? `${n(extra)} more ${extra === 1 ? 'row' : 'rows'} went to Rows to fix because the table changed after the preview` : null,
    rowsToFix: imp.status === 'done' && imp.sentToFix && imp.tableId ? { tableId: imp.tableId, importId: imp.id, text: `${n(imp.sentToFix)} sent to Rows to fix` } : null,
    left: imp.sentToFix ? leftToFix(row.open, imp.sentToFix) : null,
    undone: imp.status === 'undone' && imp.undoneAt ? `Undone by ${row.undoneBy}, ${whenText(imp.undoneAt, timeZone)}` : null,
    progress: progress ? { done: progress.done, total: progress.total, text: progressText(progress.done, progress.total) } : null,
    interruptedReason: dead ? imp.interruptedReason ?? 'The server stopped during the import. Nothing was saved.' : imp.interruptedReason,
    // Q14: the loser of a same-name race is offered the table the winner made
    offer: status === 'interrupted' && imp.destination === 'new' && imp.moduleId ? await offerFor(db, actor, imp.moduleId, imp.tableName) : null,
    canDownload: mayDownload(actor, rights),
    canUndo: imp.status === 'done' && !row.trashedAt && mayUndo(actor, imp, row.ownerId),
    // offered as soon as the line shows stopped: Run again records a known-dead line as stopped first (F26)
    canRunAgain: status === 'interrupted' && mayRunAgain(actor, imp),
    // whether the stored status is final; until then the open line keeps asking (F26)
    settled: imp.status !== 'importing',
  }
}

export type ImportLine = Awaited<ReturnType<typeof lineView>>

async function offerFor(db: Executor, actor: Actor, moduleId: number, name: string) {
  const taken = await findLiveTableByName(db, moduleId, name)
  if (!taken || !(await importableTables(db, actor)).some((t) => t.tableId === taken.id)) return null
  return { tableId: taken.id, label: `Import into ${taken.name}` }
}

/** One import's line, with its progress while it runs: for the importer, an admin, or a viewer of its table. */
export async function get(db: Db, importId: number, actor: Actor, timeZone: string) {
  const [row] = await lineQuery(db).where(eq(imports.id, importId))
  if (!row) throw new NotFound()
  const allowed = actor.isAdmin || row.imp.createdBy === actor.id || (row.imp.tableId !== null && (await rightsOn(db, actor, row.imp.tableId)).view)
  if (!allowed) throw new NotFound()
  return lineView(db, row, actor, timeZone)
}

/** A table's Imports tab: anyone who can view the table sees every line. */
export async function listForTable(db: Db, tableId: number, actor: Actor, timeZone: string) {
  const rows = await lineQuery(db).where(eq(imports.tableId, tableId)).orderBy(desc(imports.id))
  return Promise.all(rows.map((r) => lineView(db, r, actor, timeZone)))
}

/** The app's Imports page, for admins: every import, removed tables included. */
export async function listAll(db: Db, actor: Actor, timeZone: string) {
  if (!actor.isAdmin) throw new Forbidden('Only admins can see every import.')
  const rows = await lineQuery(db).orderBy(desc(imports.id)).limit(500)
  return Promise.all(rows.map((r) => lineView(db, r, actor, timeZone)))
}

/** The original file, exactly as uploaded: for people who can edit the table (Q2), or an admin. */
export async function originalFile(db: Db, importId: number, actor: Actor, tableId?: number) {
  const [row] = await db.select({ imp: imports, file: storedFiles }).from(imports).innerJoin(storedFiles, eq(storedFiles.id, imports.fileId)).where(eq(imports.id, importId))
  if (!row || (tableId !== undefined && row.imp.tableId !== tableId)) throw new NotFound()
  const rights = actor.isAdmin || row.imp.tableId === null ? null : await rightsOn(db, actor, row.imp.tableId)
  if (!mayDownload(actor, rights)) throw new Forbidden('Only people who can edit this table can download its files.')
  return { name: row.file.name, mime: row.file.mime, bytes: row.file.bytes }
}

// ---- undo ----

async function undoContext(db: Executor, importId: number, tableId: number, actor: Actor) {
  const [row] = await lineQuery(db).where(and(eq(imports.id, importId), eq(imports.tableId, tableId)))
  if (!row) throw new NotFound()
  const { imp } = row
  if (!mayUndo(actor, imp, row.ownerId)) throw new Forbidden('Only the person who ran this import, the table\'s owner or an admin can undo it.')
  if (imp.status !== 'done') throw new Refused('Only a finished import can be undone.')
  const design = await getDesign(db, tableId)
  const t = sql.identifier(physicalName(tableId))
  const added = (await db.execute<{ id: string }>(sql`select id from ${t} where id in (select ${addedRecords.recordId} from ${addedRecords} where ${addedRecords.importId} = ${importId})`)).rows.map((r) => Number(r.id))
  return { imp, design, added }
}

/** Who changed which of these records since the import, by name. */
async function changedSince(db: Executor, tableId: number, importerId: string, since: Date, recordIds?: number[]) {
  if (recordIds && !recordIds.length) return { names: [], rows: 0 }
  const res = await db.select({ recordId: recordHistory.recordId, name: user.name }).from(recordHistory)
    .innerJoin(user, eq(user.id, recordHistory.by))
    .where(and(eq(recordHistory.tableId, tableId), eq(recordHistory.kind, 'updated'), sql`${recordHistory.by} <> ${importerId}`,
      sql`${recordHistory.at} > ${since}`, recordIds ? inArray(recordHistory.recordId, recordIds) : undefined))
    .orderBy(recordHistory.id) // names in the order they first changed a row
  return { names: [...new Set(res.map((r) => r.name))], rows: new Set(res.map((r) => r.recordId)).size }
}

/** Rows of other tables that link to these records: undo would break them, so it is refused (Q27). */
/**
 * Rows of other tables that link to these rows (Q27). Tables in the trash count too: their rows still
 * hold the links, and the foreign key would refuse the delete.
 */
async function linksTo(db: Executor, tableId: number, ids: number[]) {
  if (!ids.length) return null
  const links = await db.select({ tableId: columns.tableId, columnId: columns.id, tableName: tables.name, trashedAt: tables.trashedAt }).from(columns)
    .innerJoin(tables, eq(tables.id, columns.tableId))
    .where(and(eq(columns.type, 'link'), sql`(${columns.settings}->>'linkTableId')::int = ${tableId}`))
    .orderBy(tables.trashedAt, tables.name)
  for (const l of links) {
    const [{ count }] = (await db.execute<{ count: string }>(sql`select count(*) from ${sql.identifier(physicalName(l.tableId))}
      where ${sql.identifier(physicalColumn(l.columnId))} = any(${sql.param(ids)}::bigint[])`)).rows
    if (Number(count)) return UNDO.links(Number(count), l.tableName, l.trashedAt !== null)
  }
  return null
}

/**
 * What stops an undo: other rows linking to the rows it would take away (Q27). For an import that
 * created its table that is every row of the table, though undo only sends it to the trash (V14).
 */
async function undoBlockedBy(db: Executor, tableId: number, createdTable: boolean, added: number[]) {
  const ids = createdTable
    ? (await db.execute<{ id: string }>(sql`select id from ${sql.identifier(physicalName(tableId))}`)).rows.map((r) => Number(r.id))
    : added
  return linksTo(db, tableId, ids)
}

export async function undoWarning(db: Db, tableId: number, importId: number, actor: Actor) {
  const { imp, design, added } = await undoContext(db, importId, tableId, actor)
  const lines: string[] = []
  if (imp.createdTable) {
    const [{ count }] = (await db.execute<{ count: string }>(sql`select count(*) from ${sql.identifier(physicalName(tableId))}`)).rows
    lines.push(UNDO.newTable(design.name, Number(count)))
    const others = await changedSince(db, tableId, imp.createdBy, imp.createdAt)
    if (others.rows) lines.push(UNDO.othersChanged(others.names, others.rows))
  } else {
    if (added.length) lines.push(UNDO.addedRows(added.length))
    if (imp.updated) lines.push(UNDO.updated(imp.updated))
    const others = await changedSince(db, tableId, imp.createdBy, imp.createdAt, added)
    if (others.rows) lines.push(UNDO.othersChangedAdded(others.names, others.rows, added.length))
  }
  const blocked = await undoBlockedBy(db, tableId, imp.createdTable, added)
  return { lines: blocked ? [...lines, blocked] : lines, canUndo: !blocked }
}

/**
 * Undo, in one transaction under the table's lock: a new table goes to the trash; otherwise the rows
 * the import added (including ones later added from its Rows to fix) are removed. Its open waiting
 * rows are discarded with "import undone". Updated rows and added columns stay.
 */
export async function undo(db: Db, tableId: number, importId: number, actor: Actor) {
  return inTableTransaction(db, tableId, async (tx) => {
    const { imp, added } = await undoContext(tx, importId, tableId, actor)
    const blocked = await undoBlockedBy(tx, tableId, imp.createdTable, added)
    if (blocked) throw new Refused(blocked)
    if (imp.createdTable) await trashTable(tx, tableId, actor.id)
    else {
      if (added.length) await tx.execute(sql`delete from ${sql.identifier(physicalName(tableId))} where id = any(${sql.param(added)}::bigint[])`)
    }
    await changeWaitingRows(tx, and(eq(rowsToFix.importId, importId), eq(rowsToFix.status, 'open')), { status: 'discarded', discardedReason: 'import undone' }, actor.id)
    await tx.update(imports).set({ status: 'undone', undoneBy: actor.id, undoneAt: new Date() }).where(eq(imports.id, importId))
    return { undone: true, removed: imp.createdTable ? null : added.length }
  })
}
