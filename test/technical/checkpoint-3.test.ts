// Technical checks from the final checkpoint (F22-F31), no scenario.
import { describe, expect, test } from 'bun:test'
import { grant, moduleNamed, person, tableNamed } from '../harness'
import { recordsByName } from '../imports'
import { importInto, planInto } from '../spreadsheet-import/existing-table'

const message = (e: { value: unknown } | null) => (e?.value as { message?: string } | undefined)?.message

/** Suppliers S-1, S-2 and an empty Orders whose Supplier column links to Suppliers. */
async function ordersLinkingSuppliers() {
  const siraj = await person('Siraj')
  const m = await moduleNamed('Purchasing', [siraj])
  const suppliers = await tableNamed(siraj, m.id, 'Suppliers', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }],
    [{ Code: 'S-1', Name: 'Acme' }, { Code: 'S-2', Name: 'Bharat' }])
  const orders = await tableNamed(siraj, m.id, 'Orders', [
    { name: 'Order', type: 'text', key: true }, { name: 'Supplier', type: 'link', settings: { linkTableId: suppliers.id } }, { name: 'Qty', type: 'whole_number' },
  ])
  return { siraj, m, suppliers, orders }
}

describe('[technical] Final checkpoint', () => {
  test('F22: a file column mapped by name onto an existing link column is read as a link', async () => {
    const { siraj, suppliers, orders } = await ordersLinkingSuppliers()
    const file = [['Order', 'Supplier', 'Qty'], ['O-1', 's-2', 3], ['O-2', 'Acme', 5], ['O-3', 'S-9', 1]]
    const { plan } = await planInto(siraj, orders.id, file, { mode: 'add' })
    expect(plan.columns[1]).toMatchObject({ action: 'map', type: 'link', fitText: "1 of 3 don't fit", samples: ['Bharat', 'Acme', 'S-9'] })
    expect(plan.columns[1].misfits.map((m) => m.reason)).toEqual(['matches no row in Suppliers'])
    const { line } = await importInto(siraj, orders.id, file, { mode: 'add' })
    expect(line.summary).toBe('2 added · 1 sent to Rows to fix')
    const { rows } = await recordsByName(siraj, orders.id)
    expect(rows.map((r) => r.Supplier)).toEqual([suppliers.recordIds[1], suppliers.recordIds[0]])
  })
})
