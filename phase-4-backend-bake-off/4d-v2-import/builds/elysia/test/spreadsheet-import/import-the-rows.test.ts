import { describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { recordHistory } from '../../src/server/db/schema'
import { harness, moduleNamed, person, waitForImport } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { suppliers, xlsx } from '../files'

describe('Import the rows', () => {
  test('The new table opens with every row', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { line } = await runImport(siraj, 'suppliers.xlsx', xlsx(suppliers(40)), { startedFromModuleId: m.id })

    expect(line.status).toBe('done')
    expect(line.summary).toBe('40 added')
    // "Open table" shows the 40 records
    const { table, total, rows } = await recordsByName(siraj, line.tableId!)
    expect(table.name).toBe('Suppliers')
    expect(table.columns.map((c) => [c.name, c.type])).toEqual([
      ['Name', 'text'], ['Code', 'text'], ['Rating', 'whole_number'], ['Active', 'yes_no'], ['Since', 'date'],
    ])
    expect(total).toBe(40)
    expect(rows[0]).toEqual({ Name: 'Acme Traders 1', Code: 'SUP-001', Rating: '2', Active: true, Since: '2019-02-02' })
    expect(rows[2].Active).toBe(false)
    // each record was saved as a normal save: version 1 with its history
    const { db } = await harness()
    const history = await db.select().from(recordHistory).where(eq(recordHistory.tableId, line.tableId!))
    expect(history).toHaveLength(40)
    expect(history.every((h) => h.kind === 'added' && h.version === 1 && h.importId === line.id)).toBe(true)
  })
})

describe('Import the rows', () => {
  test("Rows that don't fit wait", async () => {
    const { importSuppliers } = await import('../rows-to-fix/helpers')
    const { supplierRows } = await import('../rows-to-fix/helpers')
    const { line, tableId, importId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a'; r[30][2] = 'n/a' }))
    expect(line.counts).toMatchObject({ added: 38, sentToFix: 2 })
    expect(line.summary).toBe('38 added · 2 sent to Rows to fix')
    expect(line.rowsToFix).toEqual({ tableId, importId, text: '2 sent to Rows to fix' })
  })
})

describe('[technical] Import progress', () => {
  test('progress is visible mid-way through a 3-batch import', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const s = await harness()
    let release!: () => void
    const paused = new Promise<void>((r) => (release = r))
    let reached!: () => void
    const atFirstBatch = new Promise<void>((r) => (reached = r))
    s.faults.afterBatch = async (done) => {
      if (done === 1000) {
        reached()
        await paused
      }
    }
    try {
      const { fileId, plan } = await planFor(siraj, 'big.xlsx', xlsx(suppliers(2500)), { startedFromModuleId: m.id })
      const { data } = await siraj.api.api.imports.post({ choices: { fileId, startedFromModuleId: m.id }, previewed: plan.stamp })
      await atFirstBatch
      const { data: mid } = await siraj.api.api.imports({ importId: data!.importId }).get()
      expect(mid!.status).toBe('importing')
      expect(mid!.progress!.text).toBe('1,000 of 2,500 imported')
      release()
      const line = await waitForImport(siraj, data!.importId)
      expect(line.summary).toBe('2,500 added')
      expect(line.progress!.text).toBe('2,500 of 2,500 imported')
    } finally {
      s.faults.afterBatch = undefined
    }
  })
})
