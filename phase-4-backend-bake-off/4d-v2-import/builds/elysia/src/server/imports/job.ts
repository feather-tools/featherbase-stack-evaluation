// The import job (design.md §2.6, §4). Phase A (parse, read, build intents) runs with
// nothing locked; phase B is one transaction holding only what must be atomic.
import { and, eq, sql } from 'drizzle-orm'
import { PgBoss } from 'pg-boss'
import { normalise } from '../../shared/normalise'
import { canCreateTablesIn, readingDefaults, rightsOn, storedDefaults } from '../access'
import type { ReadingDefaults } from '../cells'
import { toActor } from '../access/plugin'
import type { Db } from '../db/client'
import { importColumns, importProgress, imports, modules, user } from '../db/schema'
import { addColumns, createTable, findLiveTableByName, getDesign, lockNewTableName, lockTable, type TableDesign } from '../designs'
import type { RowIntent } from '../records'
import { saveIntoTable, type ImportRowRef } from '../rows-to-fix'
import type { ImportChoices } from './choices'
import { deleteStaleUploads } from './files'
import { PlanRefused, prepare, type Mode, type ResolvedColumn } from './pipeline'
import { mayRunAgain } from './rules'
import { FileRefused } from '../spreadsheet'
import { FILE_REFUSED } from '../../shared/wording'
import { Forbidden, NotFound, Refused } from '../errors'
import { fromDrizzle } from 'pg-boss'
import type { Executor } from '../db/client'

export const RUN_QUEUE = 'import-run'
export const CLEANUP_QUEUE = 'staged-files-cleanup'
export const INTERRUPTED_QUEUE = 'import-interrupted'

/** Test and dev seam: a forced failure, and a pause after each batch (design.md §2.6). */
export type ImportFaults = {
  failAfterRow?: number
  /** fail the first import that reaches this row, then disarm (for trying "Run again") */
  failOnceAfterRow?: number
  afterBatch?: (done: number) => Promise<void>
}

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

export type RunJob = { importId: number; attempt: number }

export async function startRunWorker(deps: JobDeps) {
  await deps.boss.work<RunJob>(RUN_QUEUE, { localConcurrency: 2, groupConcurrency: 1 }, async ([job]) => {
    await runImport(deps, job.data.importId, job.data.attempt ?? 1)
  })
}

/** How often a running import says it is alive, and how long a silence means its worker is dead. */
export const TICK_MS = 2_000
export const DEAD_AFTER_MS = 10_000

/**
 * Mark running imports whose worker stopped ticking as Interrupted, at once: the process died, so its
 * transaction rolled back (design.md §4). pg-boss's heartbeat failure follows later, as a backstop.
 */
export async function sweepDeadImports(deps: Pick<JobDeps, 'db' | 'boss'>) {
  const swept = await deps.db.execute<{ job_id: string | null }>(sql`update ${imports} set status = 'interrupted', interrupted_reason = coalesce(${imports.interruptedReason}, ${SERVER_STOPPED})
    where ${imports.status} = 'importing' and ${imports.id} in (
      select ${importProgress.importId} from ${importProgress}
      where ${importProgress.startedAt} is not null and ${importProgress.updatedAt} < now() - make_interval(secs => ${DEAD_AFTER_MS / 1000}))
    returning ${imports.jobId} as job_id`)
  // its job is failed too, so it no longer holds the table's place in the queue (F32): Run again,
  // and other imports into the table, start at once instead of waiting for pg-boss's own check.
  // The dead letter it produces finds the line already stopped and does nothing.
  const jobIds = swept.rows.map((r) => r.job_id).filter((id): id is string => id !== null)
  if (jobIds.length) await deps.boss.fail(RUN_QUEUE, jobIds, { reason: 'The worker stopped ticking' })
}

export async function startWorkers(deps: JobDeps) {
  await startRunWorker(deps)
  await deps.boss.work(CLEANUP_QUEUE, async () => {
    await deleteStaleUploads(deps.db)
  })
  // a job that failed without its handler noticing (the process died; the heartbeat lapsed);
  // only its own run: a late message must not interrupt a Run again
  await deps.boss.work<RunJob>(INTERRUPTED_QUEUE, async ([job]) => {
    await deps.db.update(imports).set({ status: 'interrupted', interruptedReason: sql`coalesce(${imports.interruptedReason}, ${SERVER_STOPPED})` })
      .where(sql`${imports.id} = ${job.data.importId} and ${imports.status} = 'importing' and ${imports.attempt} = ${job.data.attempt ?? 1}`)
  })
  const sweep = setInterval(() => { sweepDeadImports(deps).catch((e) => console.error('[sweep]', e.message)) }, 5_000)
  sweep.unref?.()
  return () => clearInterval(sweep)
}

/** Run again: the same stored file and choices, as the next attempt on the same line. */
export async function runAgain(deps: JobDeps, importId: number, actor: { id: string; isAdmin: boolean }) {
  await sweepDeadImports(deps) // a line already shown as stopped is recorded as stopped first
  return deps.db.transaction(async (tx) => {
    const [imp] = await tx.select().from(imports).where(eq(imports.id, importId)).for('update')
    if (!imp) throw new NotFound()
    if (!mayRunAgain(actor, imp)) throw new Forbidden('Only the person who ran this import or an admin can run it again.')
    if (imp.status !== 'interrupted') throw new Refused('Only an interrupted import can be run again.')
    // a column it mapped into is gone: it can't run as it was (Import the rows)
    if (imp.destination === 'existing' && imp.tableId) {
      const design = await getDesign(tx, imp.tableId)
      const mapped = await tx.select().from(importColumns).where(and(eq(importColumns.importId, importId), eq(importColumns.action, 'mapped')))
      const gone = mapped.find((m) => m.columnId === null || !design.columns.some((c) => c.id === m.columnId))
      if (gone) throw new Refused(`${(gone.rule as { name?: string }).name ?? gone.header} no longer exists in ${design.name}; start a new import.`)
    }
    const attempt = imp.attempt + 1
    await tx.update(imports).set({ status: 'importing', interruptedReason: null, attempt }).where(eq(imports.id, importId))
    await tx.update(importProgress).set({ done: 0, startedAt: null, updatedAt: new Date() }).where(eq(importProgress.importId, importId))
    const jobId = await deps.boss.send(RUN_QUEUE, { importId, attempt } satisfies RunJob, {
      db: fromDrizzle(tx, sql), group: { id: groupOf(imp.moduleId!, imp.tableName, imp.destination === 'existing' ? imp.tableId : null) },
    })
    await tx.update(imports).set({ jobId }).where(eq(imports.id, importId))
    return { importId }
  })
}

export const groupOf = (moduleId: number, name: string, tableId?: number | null) =>
  tableId ? `table:${tableId}` : `new:${moduleId}:${normalise(name)}`

export async function runImport(deps: JobDeps, importId: number, attempt = 1) {
  const { db, faults } = deps
  const [imp] = await db.select().from(imports).where(eq(imports.id, importId))
  if (!imp || imp.status !== 'importing' || imp.attempt !== attempt) return // a stale job from an earlier run
  const [u] = await db.select().from(user).where(eq(user.id, imp.createdBy))
  const actor = toActor(u)
  const cols = await db.select().from(importColumns).where(eq(importColumns.importId, importId))
  const intoExisting = imp.destination === 'existing'
  const choices: ImportChoices = {
    fileId: imp.fileId,
    sheet: imp.sheet ?? undefined,
    header: imp.headerRow ? { row: imp.headerRow } : { none: true },
    destination: intoExisting ? { kind: 'existing', tableId: imp.tableId! } : { kind: 'new', moduleId: imp.moduleId!, name: imp.tableName },
    startedFromModuleId: imp.startedFromModuleId ?? undefined,
    ...(imp.displayColumn ? { displayColumn: imp.displayColumn } : {}),
    columns: Object.fromEntries(cols.map((c) => [String(c.position), c.rule as ResolvedColumn])),
    ...(intoExisting ? { mode: imp.mode as Mode, ...(imp.matchColumnId ? { matchColumnId: imp.matchColumnId } : {}) } : {}),
  }
  const defaults = imp.readingDefaults ? storedDefaults(imp.readingDefaults) : readingDefaults(actor, {})
  const replan = (executor: Executor) => prepare(executor, choices, actor, defaults, { uploadedBy: imp.createdBy, fresh: true })

  // the liveness tick, outside the transaction: a silence of DEAD_AFTER_MS means this worker died
  const tick = setInterval(() => {
    db.update(importProgress).set({ updatedAt: new Date() }).where(eq(importProgress.importId, importId)).catch(() => {})
  }, TICK_MS)
  try {
    // Phase A: nothing locked. The stored rules hold every settled setting; the stored defaults cover the rest.
    let prepared = await replan(db)
    await db.update(importProgress).set({ startedAt: new Date(), done: 0, total: prepared.intents.length, updatedAt: new Date() })
      .where(eq(importProgress.importId, importId))

    await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '5s'`)
      let design: TableDesign
      let added: { position: number; id: number }[]
      if (intoExisting) {
        await lockTable(tx, imp.tableId!)
        // the design changed between phase A and the lock: prepare again, under the lock
        const now = await getDesign(tx, imp.tableId!)
        if (prepared.destination.kind === 'existing' && now.designVersion !== prepared.destination.design.designVersion) prepared = await replan(tx)
        const rights = await rightsOn(tx, actor, imp.tableId!)
        const mode = imp.mode as Mode
        const toAdd = prepared.columns.filter((c) => c.choice.action === 'add')
        if ((mode !== 'update' && !rights.add) || (mode !== 'add' && !rights.edit) || (toAdd.length && !rights.change_columns))
          throw new Interrupt(`${actor.name} no longer has the rights this import needs.`)
        const result = await addColumns(tx, imp.tableId!, toAdd.map((c) => ({ name: c.choice.name, type: c.choice.type, required: c.choice.required, unique: c.choice.unique, settings: c.choice.settings })))
        design = result.design
        added = toAdd.map((c, i) => ({ position: c.position, id: result.added[i].id }))
      } else {
        await lockNewTableName(tx, imp.moduleId!, imp.tableName)
        if (!(await canCreateTablesIn(tx, actor, imp.moduleId!))) throw new Interrupt(`${actor.name} can no longer create tables here.`)
        const taken = await findLiveTableByName(tx, imp.moduleId!, imp.tableName)
        if (taken) {
          const [mod] = await tx.select({ name: modules.name }).from(modules).where(eq(modules.id, imp.moduleId!))
          throw new Interrupt(`${mod.name} already has a table called ${taken.name}.`) // Q14
        }
        const kept = prepared.columns.filter((c) => !c.choice.skip)
        design = await createTable(tx, {
          moduleId: imp.moduleId!, name: imp.tableName,
          columns: kept.map((c) => ({ name: c.choice.name, type: c.choice.type, required: c.choice.required, unique: c.choice.unique, key: c.choice.key, settings: c.choice.settings })),
          displayColumn: kept.findIndex((c) => c.position === prepared.displayColumn?.position),
        }, actor.id)
        added = kept.map((c, i) => ({ position: c.position, id: design.columns[i].id }))
      }
      // columns this import created take their ids now
      const idOf = new Map(added.map((a) => [`new:${a.position}`, String(a.id)]))
      const remap = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [idOf.get(k) ?? k, v]))
      const intents: RowIntent<ImportRowRef>[] = prepared.intents.map((it) => ({
        ...it, values: remap(it.values), ref: { original: it.ref.original, current: remap(it.ref.current) },
      }))

      const result = await saveIntoTable(tx, design, intents, actor.id, {
        importId,
        onBatch: async (done) => {
          // outside the transaction: progress never waits on a lock the import holds (design.md §4)
          await db.update(importProgress).set({ done, updatedAt: new Date() }).where(eq(importProgress.importId, importId))
          if (faults.afterBatch) await faults.afterBatch(done)
          if (faults.failAfterRow !== undefined && done >= faults.failAfterRow) throw new Error(`Forced failure after row ${done}`)
          if (faults.failOnceAfterRow !== undefined && done >= faults.failOnceAfterRow) {
            faults.failOnceAfterRow = undefined
            throw new Error(`Forced failure after row ${done} (once)`)
          }
        },
      })
      for (const a of added)
        await tx.update(importColumns).set({ columnId: a.id })
          .where(sql`${importColumns.importId} = ${importId} and ${importColumns.position} = ${a.position}`)
      // the last statement: the line says Done only together with the data. If the line was shown as
      // stopped meanwhile (this worker stalled past the sweep) or a Run again took over, save nothing:
      // Interrupted must keep meaning nothing was saved
      const finished = await tx.update(imports).set({
        tableId: design.id, added: result.added, updated: result.updated, unchanged: result.unchanged,
        sentToFix: result.held, status: 'done',
      }).where(sql`${imports.id} = ${importId} and ${imports.status} = 'importing' and ${imports.attempt} = ${attempt}`)
        .returning({ id: imports.id })
      if (finished.length !== 1) throw new Interrupt(SERVER_STOPPED)
    })
  } catch (e) {
    // the transaction rolled back, so nothing of this import was saved; say so on its line
    const reason = e instanceof Interrupt || e instanceof PlanRefused ? e.message : e instanceof FileRefused ? FILE_REFUSED[e.reason] : STOPPED
    await db.update(imports).set({ status: 'interrupted', interruptedReason: reason })
      .where(sql`${imports.id} = ${importId} and ${imports.status} = 'importing' and ${imports.attempt} = ${attempt}`)
    if (e instanceof Interrupt || e instanceof PlanRefused || e instanceof FileRefused) return
    console.error(`[import ${importId}]`, e)
    throw e // pg-boss records the failure; its dead-letter copy finds the line already Interrupted
  } finally {
    clearInterval(tick)
  }
}
