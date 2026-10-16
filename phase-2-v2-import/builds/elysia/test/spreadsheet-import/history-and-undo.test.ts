import { describe, expect, test } from 'bun:test'
import { eq, sql } from 'drizzle-orm'
import { imports } from '../../src/server/db/schema'
import { fetchAs, grant, harness, moduleNamed, person, tableNamed } from '../harness'
import { recordsByName, runImport } from '../imports'
import { suppliers, xlsx } from '../files'
import { columnId, importSuppliers, rowsToFix, supplierRows, waitingRow } from '../rows-to-fix/helpers'
import { byCode, importInto, products } from './existing-table'

const linesOf = async (p: Awaited<ReturnType<typeof person>>, tableId: number) => {
  const { data, error } = await p.api.api.tables({ tableId }).imports.get()
  if (error) throw new Error(JSON.stringify(error.value))
  return data
}
const warningOf = async (p: Awaited<ReturnType<typeof person>>, tableId: number, importId: number) =>
  (await p.api.api.tables({ tableId }).imports({ importId }).undo.get()).data!
const undo = (p: Awaited<ReturnType<typeof person>>, tableId: number, importId: number) => p.api.api.tables({ tableId }).imports({ importId }).undo.post()

describe('See past imports', () => {
  test("A table's import history", async () => {
    const { siraj, table } = await products()
    const first = await importInto(siraj, table.id, [['Code', 'Price'], ['P-101', 5], ['P-102', 6]])
    const second = await importInto(siraj, table.id, [['Code', 'Name'], ['P-500', 'New']], { mode: 'add' }, 'new-products.xlsx')
    const lines = await linesOf(siraj, table.id)
    expect(lines.map((l) => [l.id, l.fileName, l.by, l.summary, l.statusText])).toEqual([
      [second.importId, 'new-products.xlsx', 'Siraj', '1 added', 'Done'],
      [first.importId, 'price-list.xlsx', 'Siraj', '2 updated', 'Done'],
    ])
    expect(lines[0].atText).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/)
  })

  test('Download the original file', async () => {
    const { siraj, table } = await products()
    const bytes = xlsx([['Code', 'Price'], ['P-101', 5]])
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ['P-101', 5]])
    const line = (await linesOf(siraj, table.id))[0]
    expect(line.canDownload).toBe(true)
    const res = await fetchAs(siraj, `/api/tables/${table.id}/imports/${importId}/file`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('price-list.xlsx')
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true) // exactly as uploaded
  })

  test("A viewer can't download the file", async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ['P-101', 5]])
    const sam = await person('Sam')
    await grant(table.id, sam, ['view'])
    const lines = await linesOf(sam, table.id)
    expect(lines).toHaveLength(1) // he sees the history lines
    expect(lines[0].canDownload).toBe(false) // but no "Download file"
    expect((await fetchAs(sam, `/api/tables/${table.id}/imports/${importId}/file`)).status).toBe(403)
  })

  test("The app's Imports page is for admins", async () => {
    const sam = await person('Sam')
    expect((await sam.api.api.me.get()).data!.isAdmin).toBe(false) // so the page isn't offered
    expect((await sam.api.api.admin.imports.get()).error?.status).toBe(403)
    const admin = await person('Admin', { admin: true })
    expect((await admin.api.api.admin.imports.get()).error).toBeNull()
  })

  test('An undone import in the history', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Name'], ['P-500', 'New']], { mode: 'add' })
    await undo(siraj, table.id, importId)
    const { db } = await harness()
    await db.update(imports).set({ undoneAt: new Date('2026-10-01T05:12:00Z') }).where(eq(imports.id, importId)) // 10:42 in India
    const line = (await linesOf(siraj, table.id))[0]
    expect(line.statusText).toBe('Undone')
    expect(line.undone).toBe('Undone by Siraj, 1 Oct 10:42')
  })

  test("Adding isn't enough to download", async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Name'], ['P-500', 'New']], { mode: 'add' })
    const sam = await person('Sam')
    await grant(table.id, sam, ['view', 'add'])
    expect((await linesOf(sam, table.id))[0].canDownload).toBe(false)
  })

  test('A line from an earlier year', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Name'], ['P-500', 'New']], { mode: 'add' })
    await undo(siraj, table.id, importId)
    const { db } = await harness()
    await db.update(imports).set({ undoneAt: new Date('2025-10-01T05:12:00Z') }).where(eq(imports.id, importId)) // 10:42 in India
    expect((await linesOf(siraj, table.id))[0].undone).toBe('Undone by Siraj, 1 Oct 2025 10:42')
  })

  test("A restored table's imports", async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const row = (await rowsToFix(siraj, tableId)).rows[0]
    await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: [row.id], userId: siraj.id })
    expect((await siraj.api.api.tables({ tableId }).remove.post()).error).toBeNull()
    // in the trash, its Rows to fix go with it
    expect((await siraj.api.api['assigned-to-me'].get()).data!.some((t) => t.tableId === tableId)).toBe(false)
    expect((await siraj.api.api.trash({ tableId }).restore.post()).error).toBeNull()
    const line = (await linesOf(siraj, tableId)).find((l) => l.id === importId)!
    expect([line.tableRemoved, line.tableText]).toEqual([false, 'Suppliers'])
    expect((await rowsToFix(siraj, tableId)).rows.map((r) => r.id)).toEqual([row.id]) // its Rows to fix are back
    expect((await siraj.api.api['assigned-to-me'].get()).data!.some((t) => t.tableId === tableId)).toBe(true)
  })

  test("A removed table's imports", async () => {
    const admin = await person('Siraj', { admin: true })
    const { tableId, importId } = await importSuppliers(supplierRows(), {}, admin)
    expect((await admin.api.api.tables({ tableId }).remove.post()).error).toBeNull()
    const { data } = await admin.api.api.admin.imports.get()
    const line = data!.find((l) => l.id === importId)!
    expect([line.tableName, line.tableRemoved]).toEqual(['Suppliers', true])
    expect(line.tableText).toBe('Suppliers (table removed)')
  })
})

describe('Undo an import', () => {
  test('Undo a new table', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows())
    expect((await warningOf(siraj, tableId, importId)).lines).toEqual(['This removes Suppliers and its 40 rows.'])
    expect((await undo(siraj, tableId, importId)).error).toBeNull()
    const { data: trash } = await siraj.api.api.trash.get()
    expect(trash!.map((t) => t.id)).toContain(tableId) // the table is in the trash
    expect((await siraj.api.api.tables({ tableId }).get()).error?.status).toBe(404)
  })

  test('Others have edited the new table', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows(), { columns: { '2': { key: true } } })
    const sam = await person('Sam')
    await grant(tableId, sam, ['view', 'add', 'edit'])
    await importInto(sam, tableId, [['Code', 'Rating'], ['SUP-001', 1], ['SUP-002', 1], ['SUP-003', 1]], { mode: 'update' }, 'ratings.xlsx')
    const w = await warningOf(siraj, tableId, importId)
    expect(w.lines).toEqual(['This removes Suppliers and its 40 rows.', 'Sam changed 3 rows since.'])
    expect(w.canUndo).toBe(true) // I can still confirm
  })

  async function editedBy(names: string[], rowsEach: number[]) {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows(), { columns: { '2': { key: true } } })
    let row = 1
    for (const [i, name] of names.entries()) {
      const p = await person(name)
      await grant(tableId, p, ['view', 'edit'])
      const codes = Array.from({ length: rowsEach[i] }, () => `SUP-${String(row++).padStart(3, '0')}`)
      await importInto(p, tableId, [['Code', 'Rating'], ...codes.map((c) => [c, 9])], { mode: 'update' }, `${name}.xlsx`)
    }
    return (await warningOf(siraj, tableId, importId)).lines
  }

  test('Two people edited the rows', async () => {
    expect(await editedBy(['Sam', 'Asha'], [3, 2])).toEqual(['This removes Suppliers and its 40 rows.', 'Sam and Asha changed 5 rows since.'])
  })

  test('Three or more people edited the rows', async () => {
    expect(await editedBy(['Sam', 'Asha', 'Ravi'], [3, 2, 2])).toEqual(['This removes Suppliers and its 40 rows.', 'Sam, Asha and 1 other changed 7 rows since.'])
  })

  test('Undo added rows', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ...Array.from({ length: 8 }, (_, i) => [`P-${101 + i}`, 999]), ['P-801', 1], ['P-802', 2]], { mode: 'add-or-update' })
    expect((await warningOf(siraj, table.id, importId)).lines).toEqual([
      'This removes the 2 rows this import added.', "8 rows were updated; undo can't restore their old values",
    ])
    await undo(siraj, table.id, importId)
    const after = await byCode(siraj, table.id)
    expect(after.total).toBe(10) // the 2 are removed
    expect(after.rows['P-101'].Price).toBe('999') // the updates stay
  })

  test('Others have edited added rows', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ['P-801', 1], ['P-802', 2]], { mode: 'add' })
    const sam = await person('Sam')
    await grant(table.id, sam, ['view', 'edit'])
    await importInto(sam, table.id, [['Code', 'Price'], ['P-801', 50]], { mode: 'update' })
    expect((await warningOf(siraj, table.id, importId)).lines).toEqual(['This removes the 2 rows this import added.', 'Sam changed 1 of the 2 added rows since.'])
  })

  test('Other rows link to a table the import created', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { line, importId } = await runImport(siraj, 'products.xlsx', xlsx([['Code', 'Name'], ['P-1', 'Bolt'], ['P-2', 'Nut']]),
      { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Products' }, columns: { '1': { key: true } } })
    const productsId = line.tableId!
    const { data } = await siraj.api.api.tables({ tableId: productsId }).records.get({ query: { limit: 10 } })
    const [p1, p2] = data!.rows.map((r) => r.id)
    await tableNamed(siraj, m.id, 'Orders', [{ name: 'Order', type: 'text', key: true }, { name: 'Product', type: 'link', settings: { linkTableId: productsId } }],
      [{ Order: 'O-1', Product: p1 }, { Order: 'O-2', Product: p2 }, { Order: 'O-3', Product: p1 }])
    expect(await warningOf(siraj, productsId, importId)).toMatchObject({ canUndo: false, lines: ['This removes Products and its 2 rows.', '3 rows of Orders link to rows this import added.'] })
    const refused = await undo(siraj, productsId, importId)
    expect([refused.error?.status, (refused.error?.value as { message: string }).message]).toEqual([422, '3 rows of Orders link to rows this import added.'])
    expect((await siraj.api.api.tables({ tableId: productsId }).get()).error).toBeNull() // Products stays where it is
  })

  test('Rows from Rows to fix', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ['P-801', 'abc'], ['P-802', 'x'], ['P-803', 'y'], ['P-804', 4]], { mode: 'add' })
    const { row, view } = await waitingRow(siraj, table.id, 2)
    await siraj.api.api.tables({ tableId: table.id })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Price')]: '10' }, version: row.version })
    expect((await byCode(siraj, table.id)).total).toBe(12) // P-804 and the fixed P-801
    await undo(siraj, table.id, importId)
    expect((await byCode(siraj, table.id)).total).toBe(10) // the fixed one is removed with the others
    const discarded = await rowsToFix(siraj, table.id, { status: 'discarded' })
    expect(discarded.rows.map((r) => [r.rowNumber, r.discardedReason])).toEqual([[3, 'import undone'], [4, 'import undone']])
  })

  test('Columns the import added stay', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Notes'], ['P-801', 'new']], { mode: 'add', columns: { '2': { action: 'add' } } })
    await undo(siraj, table.id, importId)
    expect((await byCode(siraj, table.id)).table.columns.map((c) => c.name)).toContain('Notes')
  })

  async function samsImport() {
    const owner = await person('Owner')
    const { table } = await products(undefined, undefined, 'Products', owner)
    const sam = await person('Sam')
    await grant(table.id, sam, ['view', 'add', 'edit'])
    const { importId } = await importInto(sam, table.id, [['Code', 'Name'], ['P-900', 'Sam\'s']], { mode: 'add' })
    return { owner, sam, table, importId }
  }

  test("The table's owner undoes it", async () => {
    const { owner, table, importId } = await samsImport()
    expect((await linesOf(owner, table.id))[0].canUndo).toBe(true)
    expect((await undo(owner, table.id, importId)).error).toBeNull()
  })

  test('An admin undoes it', async () => {
    const { table, importId } = await samsImport()
    const admin = await person('Admin', { admin: true })
    expect((await linesOf(admin, table.id))[0].canUndo).toBe(true)
    expect((await undo(admin, table.id, importId)).error).toBeNull()
  })

  test("Someone who can't undo", async () => {
    const { table, importId } = await samsImport()
    const asha = await person('Asha')
    await grant(table.id, asha, ['view', 'add', 'edit'])
    expect((await linesOf(asha, table.id))[0].canUndo).toBe(false)
    expect((await undo(asha, table.id, importId)).error?.status).toBe(403)
  })
})

describe("Each import's share", () => {
  test('Rows left from one import', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows((r) => { for (let i = 1; i <= 18; i++) r[i][2] = 'n/a' }), { columns: { '3': { type: 'whole_number' } } })
    const view = await rowsToFix(siraj, tableId)
    const rating = columnId(view, 'Rating')
    for (const row of view.rows.slice(0, 10)) await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3' }, version: row.version })
    await siraj.api.api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: view.rows.slice(10, 14).map((r) => r.id), reason: 'dup' })
    const line = (await linesOf(siraj, tableId)).find((l) => l.id === importId)!
    expect(line.left).toBe('4 of 18 left to fix')
    void recordsByName
    void suppliers
    void sql
  })
})
