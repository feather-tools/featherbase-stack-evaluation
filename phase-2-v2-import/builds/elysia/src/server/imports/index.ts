// The import pipeline's interface (design.md §2.6). Callers never see its steps.
import { and, eq, sql } from 'drizzle-orm'
import { fromDrizzle } from 'pg-boss'
import type { Viewer } from '../../shared/types'
import { FILE_REFUSED, n, MAX_UPLOAD_BYTES, TOO_LARGE } from '../../shared/wording'
import { canCreateTablesIn, rightsOn, type Actor } from '../access'
import type { ReadingDefaults } from '../cells'
import type { Db } from '../db/client'
import { importColumns, importProgress, imports, storedFiles, user } from '../db/schema'
import { checkRows } from '../records'
import { findLiveTableByName, getDesign } from '../designs'
import { FileRefused, openWorkbook } from '../spreadsheet'
import type { ImportChoices, PreviewStamp } from './choices'
import { forget, loadFile, storeUpload } from './files'
import { groupOf, RUN_QUEUE, type JobDeps } from './job'
import { importableTables } from './destinations'
import { columnReviews, PlanRefused, prepare, previewOf, type Prepared } from './pipeline'

export { ImportChoices, PreviewStamp } from './choices'
export { runAgain, setUpQueues, startWorkers, type ImportFaults } from './job'
export { PlanRefused } from './pipeline'

import { NotFound, Refused } from '../errors'

/** Refuses a file that isn't a spreadsheet, or is locked, before anything is stored. */
export { MAX_UPLOAD_BYTES } from '../../shared/wording'

export async function upload(db: Db, file: File, actor: Actor) {
  if (file.size > MAX_UPLOAD_BYTES) throw new Refused(TOO_LARGE)
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length === 0) throw new Refused('This file is empty.')
  let parsed
  try {
    parsed = openWorkbook({ name: file.name, bytes })
  } catch (e) {
    if (e instanceof FileRefused) throw new Refused(FILE_REFUSED[e.reason])
    throw e
  }
  const { fileId } = await storeUpload(db, file, actor.id, parsed)
  return { fileId }
}

export async function discardUpload(db: Db, fileId: number, actor: Actor) {
  forget(fileId)
  await db.delete(storedFiles).where(and(eq(storedFiles.id, fileId), eq(storedFiles.uploadedBy, actor.id), eq(storedFiles.kept, false)))
}

export async function plan(db: Db, choices: ImportChoices, actor: Actor, defaults: ReadingDefaults) {
  const { p, outcomes, preview } = await evaluate(db, choices, actor, defaults)
  const viewer: Viewer = { timeZone: defaults.timeZone, dateOrder: defaults.dateOrder }
  return {
    choices: p.resolved,
    steps: [...(p.sheets.length > 1 ? ['sheet'] : []), 'header', 'destination', 'columns', 'preview'] as string[],
    file: { name: p.fileName, problem: p.problem, sheet: p.sheet, sheets: p.sheets.map((s) => ({ name: s.name, hidden: s.hidden, rows: s.filledRows })) },
    header: {
      row: p.headerRow,
      firstRows: p.grid.slice(0, 10).map((r) => r.map((c) => (c.kind === 'blank' || c.kind === 'no-saved-value' ? '' : c.kind === 'text' ? c.text : c.shown))),
      dataRows: p.dataRows.length,
    },
    destination: viewOfDestination(p.destination),
    mode: p.mode,
    displayColumn: p.displayColumn,
    ignored: p.ignored,
    tableColumns: p.destination.kind === 'existing' ? p.destination.design.columns.map((c) => ({ id: c.id, name: c.name, type: c.type })) : [],
    canAddColumns: p.destination.kind === 'existing' ? p.destination.rights.change_columns : true,
    columns: columnReviews(p, viewer, outcomes),
    preview,
    stamp: {
      designVersion: preview.designVersion, toFix: preview.counts.toFix, updated: preview.counts.updated,
      mapped: p.columns.filter((c) => c.choice.action === 'map').map((c) => ({ columnId: c.choice.columnId!, name: c.choice.name })),
    } satisfies PreviewStamp,
  }
}

export type ImportPlan = Awaited<ReturnType<typeof plan>>

/** The destination as the wizard shows it (the existing table's design stays on the server). */
function viewOfDestination(d: Prepared['destination']) {
  if (d.kind === 'new') return d
  const { design: _design, rights: _rights, ...rest } = d
  return rest
}

/** Tables I could import into whose names contain the search text, from every module. */
export async function searchDestinations(db: Db, q: string, actor: Actor) {
  const found = await importableTables(db, actor, { nameContains: q.trim() })
  return found.map(({ tableId, name, moduleId, moduleName }) => ({ tableId, name, moduleId, moduleName }))
}

/** The steps the wizard and Import share: prepare the file, check every row, work out the preview. */
async function evaluate(db: Db, choices: ImportChoices, actor: Actor, defaults: ReadingDefaults) {
  let p: Prepared
  try {
    p = await prepare(db, choices, actor, defaults, { uploadedBy: actor.id })
  } catch (e) {
    if (e instanceof FileRefused) throw new Refused(FILE_REFUSED[e.reason])
    if (e instanceof PlanRefused) throw new Refused(e.message)
    throw e
  }
  const outcomes = await checkRows(db, p.target, p.intents)
  return { p, outcomes, preview: previewOf(p, outcomes) }
}

/** Press Import: re-plan on the server, then create the line and queue its job together. */
export async function start(deps: JobDeps, choices: ImportChoices, previewed: PreviewStamp & { confirmedCount?: number }, actor: Actor, defaults: ReadingDefaults) {
  const { db, boss } = deps
  // a column the preview mapped into is gone: this can't be done any more (Import the rows)
  if (choices.destination?.kind === 'existing' && previewed.mapped?.length) {
    const design = await getDesign(db, choices.destination.tableId)
    const gone = previewed.mapped.find((m) => !design.columns.some((c) => c.id === m.columnId))
    if (gone) throw new Refused(`${gone.name} no longer exists in ${design.name}; start a new import.`)
  }
  const { p, preview } = await evaluate(db, choices, actor, defaults)
  if (preview.problem) throw new Refused(preview.problem)
  if (p.destination.problem) throw new Refused(p.destination.problem)
  if (p.mode.needsMatchColumn) throw new Refused('Choose the column rows match on.')
  if (!preview.canImport) throw new Refused('There is nothing to import.')
  const d = p.destination
  if (d.kind === 'new' && !(await canCreateTablesIn(db, actor, d.moduleId))) throw new Refused("You can't create tables in this module.")
  // a large update needs its count typed, checked here and not only in the dialog
  if (preview.needsTyping !== null && previewed.confirmedCount !== preview.needsTyping)
    throw new Refused(`Type ${preview.needsTyping} to update ${n(preview.needsTyping)} rows.`)
  // A changed design doesn't stop the import: every row is checked again as it is saved, and the
  // summary says how many more went to Rows to fix. Choices that became impossible are refused by
  // evaluate (a mapped column gone, a name taken).

  return db.transaction(async (tx) => {
    await tx.update(storedFiles).set({ kept: true }).where(eq(storedFiles.id, choices.fileId))
    const [imp] = await tx.insert(imports).values({
      ...(d.kind === 'new'
        ? { destination: 'new', moduleId: d.moduleId, tableName: d.name, createdTable: true }
        : { destination: 'existing', moduleId: d.moduleId, tableId: d.tableId, tableName: d.tableName, createdTable: false }),
      fileId: choices.fileId, fileName: p.fileName, sheet: p.fileKind === 'csv' ? null : p.sheet,
      headerRow: p.headerRow, mode: p.mode.chosen, matchColumnId: p.mode.matchColumnId, displayColumn: p.displayColumn?.position ?? null, status: 'importing',
      // what the person saw, for "<n> more rows went to Rows to fix because the table changed after the preview"
      previewedDesignVersion: previewed.designVersion, previewedToFix: previewed.toFix,
      startedFromModuleId: choices.startedFromModuleId ?? null, createdBy: actor.id,
      readingDefaults: defaults, // the job and later re-checks read the file as this person did
    }).returning({ id: imports.id })
    await tx.insert(importColumns).values(p.columns.map((c) => ({
      importId: imp.id, position: c.position, header: c.header,
      action: c.choice.action === 'map' ? 'mapped' : c.choice.action === 'skip' ? 'skipped' : 'added',
      columnId: c.choice.columnId ?? null, rule: c.choice,
    })))
    await tx.insert(importProgress).values({ importId: imp.id, done: 0, total: p.intents.length })
    const jobId = await boss.send(RUN_QUEUE, { importId: imp.id, attempt: 1 }, {
      db: fromDrizzle(tx, sql), group: { id: d.kind === 'new' ? groupOf(d.moduleId, d.name) : groupOf(d.moduleId, d.tableName, d.tableId) },
    })
    await tx.update(imports).set({ jobId }).where(eq(imports.id, imp.id))
    return { importId: imp.id }
  })
}

export { get, listAll, listForTable, originalFile, undo, undoWarning, type ImportLine } from './history'
export { loadFile }
