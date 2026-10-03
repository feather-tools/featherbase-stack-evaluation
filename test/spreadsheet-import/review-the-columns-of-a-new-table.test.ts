import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, tableNamed } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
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

  async function setUp() {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    return { siraj, m }
  }
  /** 40 suppliers: Supplier name, Code, Rating, Notes; row numbers are spreadsheet rows (header is row 1). */
  function sheet(edit: (rows: (string | number | null)[][]) => void = () => {}) {
    const rows: (string | number | null)[][] = [['Supplier name', 'Code', 'Rating', 'Notes']]
    for (let i = 1; i <= 40; i++) rows.push([`Supplier ${i}`, `SUP-${String(i).padStart(3, '0')}`, (i % 5) + 1, `note ${i}`])
    edit(rows)
    return xlsx(rows)
  }

  test("See which values don't fit", async () => {
    const { siraj, m } = await setUp()
    const { plan } = await planFor(siraj, 's.xlsx', sheet((r) => { r[16][2] = 'n/a'; r[30][2] = 'n/a' }), { startedFromModuleId: m.id })
    const rating = plan.columns[2]
    expect(rating.fitText).toBe("2 of 40 don't fit")
    expect(rating.misfits.map((x) => x.text)).toEqual(['Row 17: n/a', 'Row 31: n/a'])
  })

  test('I rename a column', async () => {
    const { siraj, m } = await setUp()
    const { line } = await runImport(siraj, 's.xlsx', sheet(), { startedFromModuleId: m.id, columns: { '1': { name: 'Name' } } })
    const { table } = await recordsByName(siraj, line.tableId!)
    expect(table.columns[0].name).toBe('Name')
  })

  test('I change a type', async () => {
    const { siraj, m } = await setUp()
    const file = sheet((r) => { r[16][2] = 'n/a'; r[30][2] = 'n/a' })
    const { plan } = await planFor(siraj, 's.xlsx', file, { startedFromModuleId: m.id, columns: { '3': { type: 'text' } } })
    expect(plan.columns[2].fitText).toBe('all 40 fit')
    expect(plan.columns[2].why).toBe('Chosen by you') // the spec's reason once I change the type (80c8cec)
  })

  test('I skip a column', async () => {
    const { siraj, m } = await setUp()
    const { line } = await runImport(siraj, 's.xlsx', sheet(), { startedFromModuleId: m.id, columns: { '4': { skip: true } } })
    const { table, rows } = await recordsByName(siraj, line.tableId!)
    expect(table.columns.map((c) => c.name)).toEqual(['Supplier name', 'Code', 'Rating'])
    expect(Object.keys(rows[0])).not.toContain('Notes')
  })

  test('I make a column required', async () => {
    const { siraj, m } = await setUp()
    const { plan } = await planFor(siraj, 's.xlsx', sheet((r) => { r[5][0] = null; r[9][0] = null }), { startedFromModuleId: m.id, columns: { '1': { required: true } } })
    expect(plan.columns[0].ruleNotes).toEqual(['2 blank in a required column'])
  })

  test('I make a column the key', async () => {
    const { siraj, m } = await setUp()
    const { plan } = await planFor(siraj, 's.xlsx', sheet((r) => { r[7][1] = 'SUP-007'; r[19][1] = 'SUP-007' }), { startedFromModuleId: m.id, columns: { '2': { key: true } } })
    expect(plan.columns[1].ruleNotes).toEqual(['1 repeated key'])
    expect(plan.preview.grouped).toContain('Code: is also in row 8 (1)')
  })

  test('I make a column a link', async () => {
    const { siraj, m } = await setUp()
    const suppliers = await tableNamed(siraj, m.id, 'Suppliers', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }],
      [{ Code: 'SUP-001', Name: 'Acme Traders' }, { Code: 'SUP-002', Name: 'Bharat Metals' }])
    const file = xlsx([['Item', 'Supplier'], ['Bolts', 'SUP-001'], ['Nuts', 'bharat metals'], ['Washers', 'Nobody']])
    const asText = await planFor(siraj, 'orders.xlsx', file, { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Orders' } })
    expect(asText.plan.columns[1].fitText).toBe('all 3 fit')
    const asLink = await planFor(siraj, 'orders.xlsx', file, {
      startedFromModuleId: m.id, destination: { kind: 'new', name: 'Orders' },
      columns: { '2': { type: 'link', settings: { linkTableId: suppliers.id } } },
    })
    expect(asLink.plan.columns[1].typeLabel).toBe('Link to Suppliers')
    expect(asLink.plan.columns[1].fitText).toBe("1 of 3 don't fit")
    expect(asLink.plan.columns[1].misfits[0].reason).toBe('matches no row in Suppliers')
    expect(asLink.plan.columns[1].samples.slice(0, 2)).toEqual(['Acme Traders', 'Bharat Metals']) // each link shows as its record
  })
})

describe('[technical] Repeated keys across write batches', () => {
  test('a key repeated at rows 3 and 1,500 of 2,001 is caught once, over the whole set', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows: (string | number)[][] = [['Code', 'Name']]
    for (let i = 1; i <= 2001; i++) rows.push([`C-${i}`, `Item ${i}`])
    rows[1499][0] = 'C-2' // spreadsheet row 1,500 repeats row 3's code
    const { plan, line } = await runImport(siraj, 'codes.xlsx', xlsx(rows), { startedFromModuleId: m.id, columns: { '1': { key: true } } })
    expect(plan.preview.grouped).toEqual(['Code: is also in row 3 (1)'])
    expect(line.summary).toBe('2,000 added · 1 sent to Rows to fix')
  }, 60_000)
})
