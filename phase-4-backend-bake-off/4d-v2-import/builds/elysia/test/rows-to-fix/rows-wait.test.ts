import { describe, expect, test } from 'bun:test'
import { columnId, importSuppliers, rowsToFix, supplierRows, waitingRow } from './helpers'

describe('Rows wait until they are fixed', () => {
  test('A row waits with its problems', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    expect(row.status).toBe('open')
    expect(row.action).toBe('add')
    expect(row.fileName).toBe('suppliers.xlsx')
    expect(row.cells[columnId(view, 'Rating')]).toMatchObject({ shown: 'n/a', problem: "Rating: “n/a” isn't a whole number" })
    expect(row.cells[columnId(view, 'Supplier name')].problem).toBeUndefined()
    expect(row.problems).toEqual(["Rating: “n/a” isn't a whole number"])
  })

  test('The count on the table', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { for (let i = 1; i <= 23; i++) r[i][2] = 'n/a' }), { columns: { '3': { type: 'whole_number' } } })
    const { data } = await siraj.api.api.tables({ tableId }).get()
    expect(data!.rowsToFixTab).toBe('Rows to fix (23)')
  })

  test('See the original value', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    const rating = columnId(view, 'Rating')
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: 'three' }, version: row.version })
    expect(data!.row.cells[rating]).toMatchObject({ shown: 'three', original: 'n/a' })
  })

  test('Filter by import', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a'; r[20][2] = 'n/a' }), { columns: { '2': { key: true } } })
    // a second file into the same table
    const { importInto } = await import('../spreadsheet-import/existing-table')
    const second = await importInto(siraj, tableId, [['Supplier name', 'Code', 'Rating'], ['Late one', 'SUP-900', 'n/a']], { mode: 'add' }, 'vendors.xlsx')
    const all = await rowsToFix(siraj, tableId)
    expect(all.rows.map((r) => r.fileName)).toEqual(['suppliers.xlsx', 'suppliers.xlsx', 'vendors.xlsx'])
    const mine = await rowsToFix(siraj, tableId, { importId })
    expect(mine.rows.map((r) => [r.rowNumber, r.importId])).toEqual([[17, importId], [21, importId]])
    expect((await rowsToFix(siraj, tableId, { importId: second.importId })).rows.map((r) => r.rowNumber)).toEqual([2])
    expect(all.imports).toEqual([{ id: importId, fileName: 'suppliers.xlsx' }, { id: second.importId, fileName: 'vendors.xlsx' }])
  })

  test('Filter by problem', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a'; r[5][0] = null }), { columns: { '1': { required: true } } })
    const view = await rowsToFix(siraj, tableId, { problem: "isn't a whole number" })
    expect(view.rows.map((r) => r.rowNumber)).toEqual([17])
    expect((await rowsToFix(siraj, tableId)).problems.map((p) => p.label)).toEqual(["isn't a whole number", 'is blank'])
  })
})
