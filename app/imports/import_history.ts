/**
 * ImportHistory (design.md §2.7): every import's history line, kept
 * forever, on the table's Imports tab and the app's Imports page, and the
 * original file. Undo arrives with 6.2.
 */
import drive from '@adonisjs/drive/services/main'
import type { Actor } from '#access/actor'
import Import from '#models/import'
import DataTable from '#models/data_table'
import ImportPolicy from '#policies/import_policy'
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

export class ImportHistory {
  /** The history lines of one table, or of every table (the app's Imports page), newest first. */
  static async lines(actor: Actor, scope: { tableId: number } | 'all'): Promise<ImportLine[]> {
    const query = Import.query().preload('creator').preload('undoer').orderBy('id', 'desc')
    if (scope !== 'all') query.where('table_id', scope.tableId)
    const imports = await query
    const tableIds = [...new Set(imports.map((i) => i.tableId).filter((id) => id !== null))]
    const tables = new Map(
      (tableIds.length ? await DataTable.query().whereIn('id', tableIds as number[]) : []).map(
        (t) => [t.id, t]
      )
    )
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
        status: STATUS[imp.status],
        counts: countsOf(imp),
        stopReason: imp.status === 'interrupted' ? imp.stopReason : null,
        undone:
          imp.status === 'undone' && imp.undoneAt
            ? { by: imp.undoer?.displayName ?? 'Someone', at: imp.undoneAt.toISO()! }
            : null,
        can: {
          download: await policy.allows('download', imp, table),
          undo: imp.status === 'done' && (await policy.allows('undo', imp, table)),
        },
      })
    }
    return lines
  }

  /** The original file, exactly as uploaded, for people who can edit the table. */
  static async download(actor: Actor, importId: number) {
    const imp = await Import.findOrFail(importId)
    const table = imp.tableId ? await DataTable.find(imp.tableId) : null
    await actor.bouncer.with(ImportPolicy).authorize('download', imp, table)
    const bytes = Buffer.from(await drive.use().getBytes(imp.originalFileKey))
    return { bytes, fileName: imp.fileName, contentType: imp.contentType }
  }
}
