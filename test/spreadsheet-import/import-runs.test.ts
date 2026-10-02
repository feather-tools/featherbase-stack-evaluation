import { describe, expect, test } from 'bun:test'
import { and, eq, sql } from 'drizzle-orm'
import { columns, importProgress, imports, tables } from '../../src/server/db/schema'
import { RUN_QUEUE, startRunWorker } from '../../src/server/imports/job'
import { harness, moduleNamed, person, waitForImport, type Person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'
import { products } from './existing-table'

const rows = (n: number) => [['Code', 'Name'], ...Array.from({ length: n }, (_, i) => [`C-${i + 1}`, `Item ${i + 1}`])]
const lineOf = async (p: Person, importId: number) => (await p.api.api.imports({ importId }).get()).data!

async function startNew(p: Person, moduleId: number, n: number, name: string) {
  const choices = { startedFromModuleId: moduleId, destination: { kind: 'new' as const, name } }
  const { fileId, plan } = await planFor(p, 'big.xlsx', xlsx(rows(n)), choices)
  const { data, error } = await p.api.api.imports.post({ choices: { fileId, ...choices }, previewed: plan.stamp })
  if (error) throw new Error(JSON.stringify(error.value))
  return data!.importId
}

describe('Import the rows', () => {
  test('The table changed after the preview', async () => {
    const { siraj, table } = await products([{ Name: 'Acme', Email: 'a@acme.in' }], [{ name: 'Name', type: 'text' }, { name: 'Email', type: 'email' }], 'Vendors')
    const file = [['Name', 'Email'], ['Bharat', 'b@b.in'], ['Kovai', null], ['Delta', null], ['Eastern', 'e@e.in']]
    const choices = { destination: { kind: 'existing' as const, tableId: table.id }, mode: 'add' as const }
    const { fileId, plan } = await planFor(siraj, 'vendors.xlsx', xlsx(file), choices)
    expect(plan.preview.countsText).toBe('4 will be added')
    // someone makes Email required after my preview
    const { db } = await harness()
    await db.update(columns).set({ required: true }).where(and(eq(columns.tableId, table.id), eq(columns.name, 'Email')))
    await db.update(tables).set({ designVersion: sql`${tables.designVersion} + 1` }).where(eq(tables.id, table.id))
    const { data } = await siraj.api.api.imports.post({ choices: { fileId, ...choices }, previewed: plan.stamp })
    const line = await waitForImport(siraj, data!.importId)
    expect(line.summary).toBe('2 added · 2 sent to Rows to fix')
    expect(line.changedSincePreview).toBe('2 more rows went to Rows to fix because the table changed after the preview')
  })

  test('A large file', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    const seen: string[] = []
    s.faults.afterBatch = async (done) => {
      if (done === 25_000) seen.push((await lineOf(siraj, importId)).progress!.text)
    }
    let importId = 0
    try {
      importId = await startNew(siraj, m.id, 50_000, 'Big')
      const line = await waitForImport(siraj, importId, 120_000)
      expect(seen).toEqual(['25,000 of 50,000 imported']) // "<n> of 50,000 imported" while it runs
      expect(line.summary).toBe('50,000 added') // and all 50,000 are imported
      const { data } = await siraj.api.api.tables({ tableId: line.tableId! }).records.get({ query: { limit: 1 } })
      expect(data!.total).toBe(50_000)
    } finally {
      s.faults.afterBatch = undefined
    }
  }, 120_000)

  test('Closing the browser', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    await startNew(siraj, m.id, 3_000, 'Left alone') // and nobody watches its progress
    // later, the import history has its summary
    const s = await harness()
    const [t] = await (async () => {
      for (let i = 0; i < 200; i++) {
        const found = await s.db.select().from(tables).where(and(eq(tables.moduleId, m.id), eq(tables.name, 'Left alone')))
        if (found.length) return found
        await Bun.sleep(50)
      }
      return []
    })()
    const { data: lines } = await siraj.api.api.tables({ tableId: t.id }).imports.get()
    expect(lines![0]).toMatchObject({ statusText: 'Done', summary: '3,000 added' })
  })

  test('An interrupted import', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    s.faults.failAfterRow = 5_000 // the server fails after row 5,000 of 10,000
    try {
      const importId = await startNew(siraj, m.id, 10_000, 'Interrupted one')
      const line = await waitForImport(siraj, importId)
      expect([line.statusText, line.canRunAgain]).toEqual(['Interrupted', true])
      // none of the 10,000 is in a table, and no table, column or row to fix was created
      const made = await s.db.select().from(tables).where(and(eq(tables.moduleId, m.id), eq(tables.name, 'Interrupted one')))
      expect(made).toHaveLength(0)
      const [{ waiting }] = (await s.db.execute<{ waiting: string }>(sql`select count(*) as waiting from rows_to_fix where import_id = ${importId}`)).rows
      expect(waiting).toBe('0')
    } finally {
      s.faults.failAfterRow = undefined
    }
  })

  test('Run again', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    s.faults.failAfterRow = 5_000
    const importId = await startNew(siraj, m.id, 10_000, 'Again')
    await waitForImport(siraj, importId)
    s.faults.failAfterRow = undefined
    const statuses: string[] = []
    s.faults.afterBatch = async () => { statuses.push((await lineOf(siraj, importId)).statusText) }
    try {
      const { error } = await siraj.api.api.imports({ importId })['run-again'].post()
      expect(error).toBeNull()
      const line = await waitForImport(siraj, importId)
      expect(statuses[0]).toBe('Importing') // its history line shows "Importing" then "Done"
      expect([line.statusText, line.summary, line.canRunAgain]).toEqual(['Done', '10,000 added', false]) // "Run again" is no longer offered
      expect((await siraj.api.api.imports({ importId })['run-again'].post()).error?.status).toBe(422)
    } finally {
      s.faults.afterBatch = undefined
    }
  })
})

describe('[technical] A worker that dies', () => {
  test('a worker shown as stopped saves nothing if it wakes up, so Interrupted always means nothing was saved', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    let importId = 0
    // its event loop stalled long enough for the sweep to mark it stopped, then it carried on
    s.faults.afterBatch = async (done) => {
      if (done === 1_000) await s.db.update(imports).set({ status: 'interrupted', interruptedReason: 'The server stopped during the import. Nothing was saved.' }).where(eq(imports.id, importId))
    }
    try {
      importId = await startNew(siraj, m.id, 3_000, 'Woke up')
      for (let i = 0; i < 200 && (await lineOf(siraj, importId)).progress?.done !== 3_000; i++) await Bun.sleep(50)
      await Bun.sleep(500)
      const line = await lineOf(siraj, importId)
      expect([line.statusText, line.interruptedReason]).toEqual(['Interrupted', 'The server stopped during the import. Nothing was saved.'])
      const made = await s.db.select().from(tables).where(and(eq(tables.moduleId, m.id), eq(tables.name, 'Woke up')))
      expect(made).toHaveLength(0)
    } finally {
      s.faults.afterBatch = undefined
    }
  })

  test('F26: a line known to be stopped offers Run again at once, and says it has not settled yet', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    let importId = 0
    let seen: Awaited<ReturnType<typeof lineOf>> | undefined
    // the worker's tick goes quiet, as when its process dies, before the sweep records it
    s.faults.afterBatch = async (done) => {
      if (done !== 1_000) return
      await s.db.update(importProgress).set({ updatedAt: new Date(Date.now() - 20_000) }).where(eq(importProgress.importId, importId))
      seen = await lineOf(siraj, importId)
      await s.db.update(imports).set({ status: 'interrupted', interruptedReason: 'The server stopped during the import. Nothing was saved.' }).where(eq(imports.id, importId))
    }
    try {
      importId = await startNew(siraj, m.id, 3_000, 'Gone quiet')
      for (let i = 0; i < 200 && !seen; i++) await Bun.sleep(50)
      expect([seen!.statusText, seen!.canRunAgain, seen!.settled]).toEqual(['Interrupted', true, false])
      for (let i = 0; i < 200 && !(await lineOf(siraj, importId)).settled; i++) await Bun.sleep(50)
      expect(await lineOf(siraj, importId)).toMatchObject({ statusText: 'Interrupted', canRunAgain: true, settled: true })
    } finally {
      s.faults.afterBatch = undefined
    }
  })

  test('S9: a worker whose attempt was taken over by Run again saves nothing', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    let importId = 0
    let taken = false
    // still "importing", but the line now belongs to a later attempt
    s.faults.afterBatch = async (done) => {
      if (done !== 1_000) return
      await s.db.update(imports).set({ attempt: sql`${imports.attempt} + 1` }).where(eq(imports.id, importId))
      taken = true
    }
    try {
      importId = await startNew(siraj, m.id, 3_000, 'Taken over')
      for (let i = 0; i < 200 && !taken; i++) await Bun.sleep(50)
      await Bun.sleep(1_000)
      const made = await s.db.select().from(tables).where(and(eq(tables.moduleId, m.id), eq(tables.name, 'Taken over')))
      expect(made).toHaveLength(0)
      const [imp] = await s.db.select().from(imports).where(eq(imports.id, importId))
      expect([imp.status, imp.added]).toEqual(['importing', 0])
    } finally {
      s.faults.afterBatch = undefined
      await s.db.update(imports).set({ status: 'interrupted', interruptedReason: 'test over' }).where(eq(imports.id, importId))
    }
  })

  test('a killed server shows its import as stopped within seconds, and Run again finishes it', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    // only the other process runs imports while this test runs
    await s.boss.offWork(RUN_QUEUE)
    let restored = false
    const free = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
    const port = free.port
    free.stop(true)
    const child = Bun.spawn(['bun', 'src/server/index.ts'], {
      env: { ...process.env, DATABASE_URL: Bun.env.TEST_DATABASE_URL!, PORT: String(port), BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret', NODE_ENV: 'development' },
      stdout: 'ignore', stderr: 'ignore',
    })
    try {
      await Bun.sleep(1500)
      const importId = await startNew(siraj, m.id, 50_000, 'Killed')
      for (let i = 0; i < 400; i++) {
        const [p] = await s.db.select().from(importProgress).where(eq(importProgress.importId, importId))
        if (p?.startedAt) break
        await Bun.sleep(25)
      }
      child.kill('SIGKILL')
      await child.exited
      const t0 = Date.now()
      let line = await lineOf(siraj, importId)
      while (line.statusText !== 'Interrupted' && Date.now() - t0 < 30_000) {
        await Bun.sleep(250)
        line = await lineOf(siraj, importId)
      }
      expect(line.statusText).toBe('Interrupted')
      expect(line.interruptedReason).toBe('The server stopped during the import. Nothing was saved.')
      expect(Date.now() - t0).toBeLessThan(20_000)
      const made = await s.db.select().from(tables).where(and(eq(tables.moduleId, m.id), eq(tables.name, 'Killed')))
      expect(made).toHaveLength(0) // nothing half-done
      await startRunWorker({ db: s.db, boss: s.boss, faults: s.faults })
      restored = true
      expect((await siraj.api.api.imports({ importId })['run-again'].post()).error).toBeNull()
      expect((await waitForImport(siraj, importId, 120_000)).summary).toBe('50,000 added')
    } finally {
      child.kill('SIGKILL')
      if (!restored) await startRunWorker({ db: s.db, boss: s.boss, faults: s.faults })
    }
  }, 180_000)
})
