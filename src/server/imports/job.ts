// The import job (design.md §2.6, §4). Phase A (parse, read, build intents) runs with
// nothing locked; phase B is one transaction holding only what must be atomic.
import { eq, sql } from 'drizzle-orm'
import { PgBoss } from 'pg-boss'
import { normalise } from '../../shared/normalise'
import { canCreateTablesIn, readingDefaults } from '../access'
import type { ReadingDefaults } from '../cells'
import { toActor } from '../access/plugin'
import type { Db } from '../db/client'
import { importColumns, importProgress, imports, modules, user } from '../db/schema'
import { createTable, findLiveTableByName, lockNewTableName } from '../designs'
import type { RowIntent } from '../records'
import { saveIntoTable, type ImportRowRef } from '../rows-to-fix'
import type { ImportChoices } from './choices'
import { deleteStaleUploads } from './files'
import { prepare, type ResolvedColumn } from './pipeline'

export const RUN_QUEUE = 'import-run'
export const CLEANUP_QUEUE = 'staged-files-cleanup'
export const INTERRUPTED_QUEUE = 'import-interrupted'

/** Test and dev seam: a forced failure, and a pause after each batch (design.md §2.6). */
export type ImportFaults = { failAfterRow?: number; afterBatch?: (done: number) => Promise<void> }

export type JobDeps = { db: Db; boss: PgBoss; faults: ImportFaults }

/** A reason the import can't go on, shown on its history line. */
export class Interrupt extends Error {}

export const STOPPED = 'The import stopped before it finished. Nothing was saved.'
export const SERVER_STOPPED = 'The server stopped during the import. Nothing was saved.'

const RUN_OPTIONS = {
  retryLimit: 0, // Interrupted is shown to the person and run again by them, never retried silently
  deadLetter: INTERRUPTED_QUEUE,
  heartbeatSeconds: 10, // pg-boss's minimum: a dead process is noticed within about 10 s plus the monitor's 10 s
  expireInSeconds: 3600,
  notify: true, // wake the worker the moment an import is queued (LISTEN/NOTIFY), rather than on its next poll
}

export async function setUpQueues(boss: PgBoss) {
  if (!(await boss.getQueue(INTERRUPTED_QUEUE))) await boss.createQueue(INTERRUPTED_QUEUE, { notify: true })
  else await boss.updateQueue(INTERRUPTED_QUEUE, { notify: true })
  if (!(await boss.getQueue(RUN_QUEUE))) await boss.createQueue(RUN_QUEUE, RUN_OPTIONS)
  else await boss.updateQueue(RUN_QUEUE, RUN_OPTIONS)
  if (!(await boss.getQueue(CLEANUP_QUEUE))) await boss.createQueue(CLEANUP_QUEUE)
  await boss.schedule(CLEANUP_QUEUE, '17 * * * *') // hourly
}

export async function startWorkers(deps: JobDeps) {
  await deps.boss.work<{ importId: number }>(RUN_QUEUE, { localConcurrency: 2, groupConcurrency: 1 }, async ([job]) => {
    await runImport(deps, job.data.importId)
  })
  await deps.boss.work(CLEANUP_QUEUE, async () => {
    await deleteStaleUploads(deps.db)
  })
  // a job that failed without its handler noticing (the process died; the heartbeat lapsed)
  await deps.boss.work<{ importId: number }>(INTERRUPTED_QUEUE, async ([job]) => {
    await deps.db.update(imports).set({ status: 'interrupted', interruptedReason: sql`coalesce(${imports.interruptedReason}, ${SERVER_STOPPED})` })
      .where(sql`${imports.id} = ${job.data.importId} and ${imports.status} = 'importing'`)
  })
}

export const groupOf = (moduleId: number, name: string, tableId?: number | null) =>
  tableId ? `table:${tableId}` : `new:${moduleId}:${normalise(name)}`

export async function runImport(deps: JobDeps, importId: number) {
  const { db, faults } = deps
  const [imp] = await db.select().from(imports).where(eq(imports.id, importId))
  if (!imp || imp.status !== 'importing') return
  const [u] = await db.select().from(user).where(eq(user.id, imp.createdBy))
  const actor = toActor(u)
  const cols = await db.select().from(importColumns).where(eq(importColumns.importId, importId))
  const choices: ImportChoices = {
    fileId: imp.fileId,
    sheet: imp.sheet ?? undefined,
    header: imp.headerRow ? { row: imp.headerRow } : { none: true },
    destination: { kind: 'new', moduleId: imp.moduleId!, name: imp.tableName },
    startedFromModuleId: imp.startedFromModuleId ?? undefined,
    columns: Object.fromEntries(cols.map((c) => [String(c.position), c.rule as ResolvedColumn])),
  }

  // Phase A: nothing locked. The stored rules hold every settled setting; the stored defaults cover the rest.
  const defaults = (imp.readingDefaults as ReadingDefaults | null) ?? readingDefaults(actor, {})
  const prepared = await prepare(db, choices, actor, defaults, { uploadedBy: imp.createdBy, fresh: true })
  await db.update(importProgress).set({ startedAt: new Date(), done: 0, total: prepared.intents.length, updatedAt: new Date() })
    .where(eq(importProgress.importId, importId))

  try {
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '5s'`)
      await lockNewTableName(tx, imp.moduleId!, imp.tableName)
      if (!(await canCreateTablesIn(tx, actor, imp.moduleId!))) throw new Interrupt(`${actor.name} can no longer create tables here.`)
      const taken = await findLiveTableByName(tx, imp.moduleId!, imp.tableName)
      if (taken) {
        const [mod] = await tx.select({ name: modules.name }).from(modules).where(eq(modules.id, imp.moduleId!))
        throw new Interrupt(`${mod.name} already has a table called ${taken.name}.`) // Q14
      }

      const kept = prepared.columns.filter((c) => !c.choice.skip)
      const design = await createTable(tx, {
        moduleId: imp.moduleId!, name: imp.tableName,
        columns: kept.map((c) => ({ name: c.choice.name, type: c.choice.type, required: c.choice.required, unique: c.choice.unique, key: c.choice.key, settings: c.choice.settings })),
      }, actor.id)
      const idOf = new Map(kept.map((c, i) => [`new:${c.position}`, String(design.columns[i].id)]))
      const intents: RowIntent<ImportRowRef>[] = prepared.intents.map((it) => ({
        ...it,
        values: Object.fromEntries(Object.entries(it.values).map(([k, v]) => [idOf.get(k)!, v])),
        ref: { original: it.ref.original, current: Object.fromEntries(Object.entries(it.ref.current).map(([k, v]) => [idOf.get(k)!, v])) },
      }))

      const result = await saveIntoTable(tx, design, intents, actor.id, {
        importId,
        onBatch: async (done) => {
          // outside the transaction: progress never waits on a lock the import holds (design.md §4)
          await db.update(importProgress).set({ done, updatedAt: new Date() }).where(eq(importProgress.importId, importId))
          if (faults.afterBatch) await faults.afterBatch(done)
          if (faults.failAfterRow !== undefined && done >= faults.failAfterRow) throw new Error(`Forced failure after row ${done}`)
        },
      })
      for (const [i, c] of kept.entries())
        await tx.update(importColumns).set({ columnId: design.columns[i].id })
          .where(sql`${importColumns.importId} = ${importId} and ${importColumns.position} = ${c.position}`)
      // the last statement: the line says Done only together with the data
      await tx.update(imports).set({
        tableId: design.id, added: result.added, updated: result.updated, unchanged: result.unchanged,
        sentToFix: result.held, status: 'done',
      }).where(eq(imports.id, importId))
    })
  } catch (e) {
    // the transaction rolled back, so nothing of this import was saved; say so on its line
    await db.update(imports).set({ status: 'interrupted', interruptedReason: e instanceof Interrupt ? e.message : STOPPED })
      .where(sql`${imports.id} = ${importId} and ${imports.status} = 'importing'`)
    if (e instanceof Interrupt) return
    console.error(`[import ${importId}]`, e)
    throw e // pg-boss records the failure; its dead-letter copy finds the line already Interrupted
  }
}
