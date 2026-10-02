import { describe, expect, test } from 'bun:test'
import { recordsByName } from '../imports'
import { columnId, importSuppliers, supplierRows, waitingRow } from './helpers'

describe('Fix a row', () => {
  test('A fixed row joins the table', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Rating')]: '3' }, version: row.version })
    expect(data!.row.status).toBe('added')
    const { rows, total } = await recordsByName(siraj, tableId)
    expect(total).toBe(40)
    expect(rows.find((r) => r['Supplier name'] === 'Supplier 16')!.Rating).toBe('3')
  })

  test('A repeated key is checked against the table', async () => {
    // row 3 and row 9 both hold SUP-101; row 3 also has a bad Rating, so both wait
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[2][1] = 'SUP-101'; r[2][2] = 'n/a'; r[8][1] = 'SUP-101' }), { columns: { '2': { key: true } } })
    const nine = await waitingRow(siraj, tableId, 9)
    expect(nine.row.problems).toEqual(['Code: “SUP-101” is also in row 3'])
    const three = await waitingRow(siraj, tableId, 3)
    await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: three.row.id }).patch({ cells: { [columnId(three.view, 'Rating')]: '4' }, version: three.row.version })
    const after = await waitingRow(siraj, tableId, 9)
    expect(after.row.problems).toEqual(['Code: “SUP-101” already exists'])
  })

  test("Still doesn't fit", async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Rating')]: 'three' }, version: row.version })
    expect(data!.row.status).toBe('open')
    expect(data!.row.problems).toEqual(["Rating: “three” isn't a whole number"])
  })
})
