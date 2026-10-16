// Technical check, no scenario: every value type survives a real import into Postgres and back.
import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { recordsByName, runImport } from '../imports'
import { excelDate, xlsx } from '../files'

describe('[technical] Every type through a real import', () => {
  test('stored values come back exactly', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const header = ['Name', 'Discount', 'Amount', 'Since', 'City', 'Colours', 'Site', 'Phone', 'Email', 'Paid', 'Met']
    const row = (i: number) => [
      `Supplier ${i}`, { v: 0.125, z: '0.0%' }, { v: 1234.5, z: '"₹"#,##0.00' }, i % 2 ? '25/12/2020' : '11/02/2021',
      i % 3 ? 'Chennai' : 'chennai', i % 2 ? 'Red, Blue' : 'Blue', 'acme.in', '044-2345 6789', `s${i}@acme.in`, i % 2 === 0, excelDate(2026, 3, 1, 9, 15),
    ]
    const { line } = await runImport(siraj, 'all.xlsx', xlsx([header, ...Array.from({ length: 24 }, (_, i) => row(i + 1))]), {
      startedFromModuleId: m.id, columns: { '5': { type: 'single_choice' }, '6': { type: 'multiple_choice' } },
    })
    expect(line.summary).toBe('24 added')
    const { table, rows } = await recordsByName(siraj, line.tableId!)
    expect(Object.fromEntries(table.columns.map((c) => [c.name, c.type]))).toEqual({
      Name: 'text', Discount: 'percent', Amount: 'currency', Since: 'date', City: 'single_choice', Colours: 'multiple_choice',
      Site: 'url', Phone: 'phone', Email: 'email', Paid: 'yes_no', Met: 'datetime',
    })
    expect(table.columns.find((c) => c.name === 'City')!.settings.options).toEqual(['Chennai'])
    expect(rows[0]).toEqual({
      Name: 'Supplier 1', Discount: '12.5', Amount: '1234.50', Since: '2020-12-25', City: 'Chennai', Colours: ['Red', 'Blue'],
      Site: 'https://acme.in', Phone: '+91 44 2345 6789', Email: 's1@acme.in', Paid: false, Met: '2026-03-01T03:45:00.000Z',
    })
    expect(rows[2].City).toBe('Chennai') // "chennai" merged into the option's spelling
  })
})
