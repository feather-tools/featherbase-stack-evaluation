import { describe, expect, test } from 'bun:test'
import { recordsByName } from '../imports'
import { columnId, importSuppliers, supplierRows, waitingRow } from '../rows-to-fix/helpers'

describe('Never lose or silently change a value', () => {
  test('A value is never blanked', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'twelve' }))
    const { rows } = await recordsByName(siraj, tableId)
    expect(rows.find((r) => r['Supplier name'] === 'Supplier 16')).toBeUndefined() // not added with Rating blank
    const { row, view } = await waitingRow(siraj, tableId, 17)
    expect(row.cells[columnId(view, 'Rating')].shown).toBe('twelve')
  })
})
