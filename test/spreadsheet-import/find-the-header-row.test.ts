import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, uploadFile } from '../harness'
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
})
