import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, uploadFile } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'

describe('Find the header row', () => {
  test('Header on row 1', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const rows = [['Supplier name', 'Code', 'City'], ['Acme Traders', 'SUP-001', 'Chennai'], ['Bharat Metals', 'SUP-002', 'Mumbai']]
    const fileId = await uploadFile(siraj, 'suppliers.xlsx', xlsx(rows))

    const { data } = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: purchasing.id })

    expect(data!.header.row).toBe(1)
    expect(data!.columns.map((c) => c.header)).toEqual(['Supplier name', 'Code', 'City'])
    expect(data!.header.dataRows).toBe(2) // the rows below it are the data
    expect(data!.columns[0].samples).toEqual(['Acme Traders', 'Bharat Metals'])
  })

  const titled = () => xlsx([
    ['Supplier list 2026'], [],
    ['Supplier name', 'Code', 'City'],
    ['Acme Traders', 'SUP-001', 'Chennai'],
    ['Name', 'Short code', 'Town'],
    ['Bharat Metals', 'SUP-002', 'Mumbai'],
  ])

  test('A title above the header', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'suppliers.xlsx', titled(), { startedFromModuleId: m.id })
    expect(plan.header.row).toBe(3)
    expect(plan.columns.map((c) => c.header)).toEqual(['Supplier name', 'Code', 'City'])
  })

  test('I pick another row', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'suppliers.xlsx', titled(), { startedFromModuleId: m.id, header: { row: 4 } })
    expect(plan.header.row).toBe(4)
    expect(plan.columns.map((c) => c.header)).toEqual(['Acme Traders', 'SUP-001', 'Chennai'])
    expect(plan.header.dataRows).toBe(2) // rows 1 to 3 are not imported
  })

  test('No header row', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = [['Acme Traders', 'SUP-001', 'Chennai'], ['Bharat Metals', 'SUP-002', 'Mumbai']]
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows), { startedFromModuleId: m.id, header: { none: true } })
    expect(plan.header.row).toBeNull()
    expect(plan.columns.map((c) => c.name)).toEqual(['Column 1', 'Column 2', 'Column 3'])
    expect(plan.header.dataRows).toBe(2) // row 1 is imported as data
    expect(plan.columns[0].samples).toEqual(['Acme Traders', 'Bharat Metals'])
  })

  test('Blank or repeated headers', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = [['Name', null, 'Name'], ['Acme', 'x', 'Acme Traders']]
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows), { startedFromModuleId: m.id })
    expect(plan.columns.map((c) => c.name)).toEqual(['Name', 'Column 2', 'Name (2)'])
  })
})
