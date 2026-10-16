import { describe, expect, test } from 'bun:test'
import { waitForImport } from '../harness'
import { byCode, planInto, products, tenProducts } from './existing-table'

const codes = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `P-${from + i}`)
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ Code: `P-${i + 1}`, Name: `Item ${i + 1}`, Price: '10' }))

describe('Preview the import', () => {
  test("Updates can't be undone", async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, [['Code', 'Price'], ...Array.from({ length: 8 }, (_, i) => [`P-${101 + i}`, 999])])
    expect(plan.preview.warnings).toEqual(["8 rows will be updated. Undo can't restore their old values."])
  })

  test('No row fits an existing table', async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, [['Code', 'Price'], ...Array.from({ length: 10 }, (_, i) => [`P-${101 + i}`, 'abc'])])
    expect(plan.preview.countsText).toBe('No rows would be added or updated; all 10 would go to Rows to fix.')
    expect(plan.preview.button).toBe('Send 10 rows to Rows to fix')
  })

  test('Several counts', async () => {
    const eleven = [...tenProducts(), { Code: 'P-111', Name: 'Product 111', Price: '110', Discount: '11', City: 'Chennai' }]
    const { siraj, table } = await products(eleven)
    const file = [['Code', 'Price'],
      ['P-901', 1], ['P-902', 2], // 2 added
      ...Array.from({ length: 8 }, (_, i) => [`P-${101 + i}`, 500 + i]), // 8 updated
      ['P-109', 108], ['P-110', 109], ['P-111', 110], // 3 unchanged
      ['P-903', 'abc']] // 1 doesn't fit
    const { plan } = await planInto(siraj, table.id, file, { mode: 'add-or-update' })
    expect(plan.preview.countsText).toBe('2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to fix')
    expect(plan.preview.button).toBe('Import 10 rows')
  })
})

describe('Import the rows', () => {
  test('A large update needs typing', async () => {
    const { siraj, table } = await products(many(1200))
    const { fileId, plan } = await planInto(siraj, table.id, [['Code', 'Price'], ...codes(1200).map((c) => [c, 11])])
    expect(plan.preview.needsTyping).toBe(1200)
    const choices = { fileId, destination: { kind: 'existing' as const, tableId: table.id } }
    const refused = await siraj.api.api.imports.post({ choices, previewed: plan.stamp })
    expect((refused.error?.value as { message: string }).message).toBe('Type 1200 to update 1,200 rows.')
    const wrong = await siraj.api.api.imports.post({ choices, previewed: plan.stamp, confirmedCount: 1000 })
    expect(wrong.error).not.toBeNull()
    const { data } = await siraj.api.api.imports.post({ choices, previewed: plan.stamp, confirmedCount: 1200 })
    expect((await waitForImport(siraj, data!.importId)).summary).toBe('1,200 updated')
  }, 60_000)

  test('A smaller update needs no typing', async () => {
    const { siraj, table } = await products(many(1000))
    const { fileId, plan } = await planInto(siraj, table.id, [['Code', 'Price'], ...codes(1000).map((c) => [c, 11])])
    expect(plan.preview.needsTyping).toBeNull()
    const { data, error } = await siraj.api.api.imports.post({ choices: { fileId, destination: { kind: 'existing', tableId: table.id } }, previewed: plan.stamp })
    expect(error).toBeNull()
    expect((await waitForImport(siraj, data!.importId)).summary).toBe('1,000 updated')
    expect((await byCode(siraj, table.id)).rows['P-1'].Price).toBe('11')
  }, 60_000)
})
