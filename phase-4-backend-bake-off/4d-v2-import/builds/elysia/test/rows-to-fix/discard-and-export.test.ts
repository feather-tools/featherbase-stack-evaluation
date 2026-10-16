import { describe, expect, test } from 'bun:test'
import { openWorkbook } from '../../src/server/spreadsheet'
import { fetchAs } from '../harness'
import { importSuppliers, rowsToFix, supplierRows, waitingRow } from './helpers'

describe('Discard a row', () => {
  test('Discard a row', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[8][2] = 'n/a' }))
    const { row } = await waitingRow(siraj, tableId, 9)
    const { error } = await siraj.api.api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: [row.id], reason: 'duplicate of row 3' })
    expect(error).toBeNull()
    expect((await rowsToFix(siraj, tableId)).rows).toHaveLength(0)
    const discarded = await rowsToFix(siraj, tableId, { status: 'discarded' })
    expect(discarded.rows.map((r) => [r.rowNumber, r.status, r.discardedReason])).toEqual([[9, 'discarded', 'duplicate of row 3']])
  })
})

const cellsOf = (bytes: ArrayBuffer) => openWorkbook({ name: 'x.xlsx', bytes: new Uint8Array(bytes) }).read('Rows to fix')
  .map((r) => r.map((c) => (c.kind === 'text' ? c.text : c.kind === 'number' ? c.value : '')))

describe('Export the list', () => {
  test('Export rows from one import', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a'; r[30][2] = 'n/a'; r[30][0] = null }), { columns: { '1': { required: true } } })
    const res = await fetchAs(siraj, `/api/tables/${tableId}/rows-to-fix/export?importId=${importId}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('.xlsx')
    expect(cellsOf(await res.arrayBuffer())).toEqual([
      ['Row', 'Reason', 'Supplier name', 'Code', 'Rating'],
      [17, "Rating: “n/a” isn't a whole number", 'Supplier 16', 'SUP-016', 'n/a'],
      [31, "Rating: “n/a” isn't a whole number; Supplier name: is blank", '', 'SUP-030', 'n/a'],
    ])
  })

  test('Export rows from several imports', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }), { columns: { '2': { key: true } } })
    const { importInto } = await import('../spreadsheet-import/existing-table')
    // a second file with its columns in another order
    await importInto(siraj, tableId, [['Rating', 'Code', 'Supplier name'], ['n/a', 'SUP-900', 'Late one']], { mode: 'add' }, 'vendors.xlsx')
    const res = await fetchAs(siraj, `/api/tables/${tableId}/rows-to-fix/export`)
    const rows = cellsOf(await res.arrayBuffer())
    expect(rows).toEqual([
      ['Row', 'File', 'Reason', 'Supplier name', 'Code', 'Rating'], // the table's columns in table order
      [17, 'suppliers.xlsx', "Rating: “n/a” isn't a whole number", 'Supplier 16', 'SUP-016', 'n/a'],
      [2, 'vendors.xlsx', "Rating: “n/a” isn't a whole number", 'Late one', 'SUP-900', 'n/a'],
    ])
  })
})

describe('Export the list', () => {
  test('Skipped columns in the export', async () => {
    const rows = supplierRows((r) => { r[16][2] = 'n/a' }).map((r, i) => [...r, i === 0 ? 'Notes' : `note ${i}`])
    const { siraj, tableId, importId } = await importSuppliers(rows, { columns: { '4': { skip: true } } })
    const res = await fetchAs(siraj, `/api/tables/${tableId}/rows-to-fix/export?importId=${importId}`)
    expect(cellsOf(await res.arrayBuffer())).toEqual([
      ['Row', 'Reason', 'Supplier name', 'Code', 'Rating', 'Notes'],
      [17, "Rating: “n/a” isn't a whole number", 'Supplier 16', 'SUP-016', 'n/a', 'note 16'],
    ])
  })
})
