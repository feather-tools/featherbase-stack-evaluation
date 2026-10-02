import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { suppliers, xlsx } from '../files'

describe('Review the columns of a new table', () => {
  test('Samples and counts', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = suppliers(40)
    rows[17][2] = 'n/a'
    rows[31][2] = 'n/a'
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows), { startedFromModuleId: m.id })

    expect(plan.columns.map((c) => [c.name, c.typeLabel, c.fitText])).toEqual([
      ['Name', 'Text', 'all 40 fit'],
      ['Code', 'Text', 'all 40 fit'],
      ['Rating', 'Whole number', "2 of 40 don't fit"],
      ['Active', 'Yes/No', 'all 40 fit'],
      ['Since', 'Date', 'all 40 fit'],
    ])
    expect(plan.columns[0].samples).toEqual(['Acme Traders 1', 'Bharat Metals 2', 'Kovai Tools 3'])
    expect(plan.columns[2].samples).toEqual(['2', '3', '4'])
    expect(plan.columns[3].samples).toEqual(['Yes', 'Yes', 'No'])
    expect(plan.columns[4].samples).toEqual(['02/02/2019', '03/03/2020', '04/04/2021'])
    expect(plan.columns.every((c) => c.why.length > 0)).toBe(true) // each shows why its type was suggested
  })
})
