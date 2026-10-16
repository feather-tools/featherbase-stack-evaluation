import { describe, expect, test } from 'bun:test'
import { and, eq } from 'drizzle-orm'
import { recordHistory } from '../../src/server/db/schema'
import { harness } from '../harness'
import { waitingRow } from '../rows-to-fix/helpers'
import { byCode, importInto, planInto, products } from './existing-table'

describe('Map the columns of an existing table', () => {
  const suppliersTable = () => products([{ Code: 'S-1', 'Supplier Name': 'Acme', City: 'Chennai' }],
    [{ name: 'Code', type: 'text', key: true }, { name: 'Supplier Name', type: 'text' }, { name: 'City', type: 'text' }], 'Suppliers')

  test('Columns map by name', async () => {
    const { siraj, table } = await suppliersTable()
    const { plan } = await planInto(siraj, table.id, [['Code', 'supplier name'], ['S-2', 'Bharat Metals'], ['S-3', 'Kovai Tools'], ['S-4', 'Delta'], ['S-5', 'Eastern']])
    const name = plan.columns[1]
    expect(name).toMatchObject({ action: 'map', columnId: table.columns[1].id, name: 'Supplier Name', samples: ['Bharat Metals', 'Kovai Tools', 'Delta'], fitText: 'all 4 fit' })
  })

  test('I change a mapping', async () => {
    const { siraj, table } = await suppliersTable()
    const { line } = await importInto(siraj, table.id, [['Code', 'Vendor'], ['S-2', 'Bharat Metals']], {
      mode: 'add', columns: { '2': { action: 'map', columnId: table.columns[1].id } },
    })
    expect(line.summary).toBe('1 added')
    expect((await byCode(siraj, table.id)).rows['S-2']['Supplier Name']).toBe('Bharat Metals')
  })

  test('A file column with no match', async () => {
    const { siraj, table } = await suppliersTable()
    const { plan } = await planInto(siraj, table.id, [['Code', 'Notes'], ['S-2', 'call first']])
    expect(plan.columns[1]).toMatchObject({ action: 'skip', fitText: 'skipped' })
  })

  test('I add a column', async () => {
    const { siraj, table } = await suppliersTable()
    const rows = [['Code', 'Notes', 'Rating'], ['S-2', 'call first', 4], ['S-3', 'cash only', 5]]
    const { plan } = await planInto(siraj, table.id, rows, { columns: { '3': { action: 'add' } } })
    expect(plan.columns[2]).toMatchObject({ action: 'add', type: 'whole_number', why: 'Whole numbers' })
    const { line } = await importInto(siraj, table.id, rows, { mode: 'add', columns: { '2': { action: 'add' }, '3': { action: 'add' } } })
    expect(line.summary).toBe('2 added')
    const after = await byCode(siraj, table.id)
    expect(after.table.columns.map((c) => c.name)).toEqual(['Code', 'Supplier Name', 'City', 'Notes', 'Rating'])
    expect(after.rows['S-3']).toMatchObject({ Notes: 'cash only', Rating: '5' })
  })

  test('A name written without spaces', async () => {
    const { siraj, table } = await products([{ Code: 'S-1', 'Supplier name': 'Acme' }], [{ name: 'Code', type: 'text', key: true }, { name: 'Supplier name', type: 'text' }], 'Suppliers')
    const { plan } = await planInto(siraj, table.id, [['Code', 'SupplierName'], ['S-2', 'Bharat']])
    expect(plan.columns[1]).toMatchObject({ header: 'SupplierName', action: 'map', name: 'Supplier name' })
  })

  test('A table column missing from the file', async () => {
    const { siraj, table } = await suppliersTable()
    const { line } = await importInto(siraj, table.id, [['Code', 'Supplier Name'], ['S-1', 'Acme Traders'], ['S-9', 'New One']], { mode: 'add-or-update' })
    expect(line.summary).toBe('1 added · 1 updated')
    const { rows } = await byCode(siraj, table.id)
    expect(rows['S-9'].City).toBeNull() // added rows have no City
    expect(rows['S-1']).toMatchObject({ 'Supplier Name': 'Acme Traders', City: 'Chennai' }) // updated rows keep theirs
  })
})

const priceList = (codes: string[], price = (c: string) => 500) => [['Code', 'Price'], ...codes.map((c) => [c, price(c)])]
const codes = (from: number, n: number) => Array.from({ length: n }, (_, i) => `P-${from + i}`)

describe('Add or update rows', () => {
  test('Add every row', async () => {
    const { siraj, table } = await products()
    const rows = [['Code', 'Name'], ...codes(201, 10).map((c) => [c, `New ${c}`])]
    const { line } = await importInto(siraj, table.id, rows, { mode: 'add' })
    expect(line.summary).toBe('10 added')
    const after = await byCode(siraj, table.id)
    expect(after.total).toBe(20)
    expect(after.rows['P-101']).toMatchObject({ Price: '100', Discount: '1' }) // the existing ones are untouched
  })

  test('Update matching rows is chosen for me', async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, priceList(codes(101, 10)))
    expect(plan.mode).toMatchObject({ chosen: 'update', matchColumnId: table.keyColumnId, why: 'Chosen because Code is the key column.' })
  })

  test('I change the mode', async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, priceList(codes(301, 4)), { mode: 'add' })
    expect(plan.mode.chosen).toBe('add')
    expect(plan.preview.countsText).toBe('4 will be added') // every row of the file will be added
  })

  test('Update matching rows', async () => {
    const { siraj, table } = await products()
    const { line } = await importInto(siraj, table.id, priceList(codes(101, 10), (c) => 1000 + Number(c.slice(2))))
    expect(line.summary).toBe('10 updated')
    const { rows } = await byCode(siraj, table.id)
    expect(rows['P-104']).toMatchObject({ Price: '1104', Name: 'Product 104', Discount: '4', City: 'Chennai' })
  })

  test('Update matching rows and add the rest', async () => {
    const { siraj, table } = await products()
    const { line } = await importInto(siraj, table.id, priceList([...codes(101, 8), 'P-901', 'P-902']), { mode: 'add-or-update' })
    expect(line.summary).toBe('2 added · 8 updated')
  })

  test('I match on another unique column', async () => {
    const withBarcode = [...tenProductsWith((p, i) => ({ ...p, Barcode: `890${i}` }))]
    const { siraj, table } = await products(withBarcode, [
      { name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }, { name: 'Price', type: 'number' }, { name: 'Barcode', type: 'text', unique: true },
    ])
    const barcode = table.columns.find((c) => c.name === 'Barcode')!.id
    const { plan, line } = await importInto(siraj, table.id, [['Barcode', 'Price'], ['8903', 999]], { mode: 'update', matchColumnId: barcode })
    expect(plan.mode.matchColumnId).toBe(barcode)
    expect(line.summary).toBe('1 updated')
    expect((await byCode(siraj, table.id)).rows['P-104'].Price).toBe('999')
  })

  const vendors = () => products([{ Name: 'Acme', Email: 'a@acme.in' }, { Name: 'Bharat', Email: 'b@bharat.in' }],
    [{ name: 'Name', type: 'text' }, { name: 'Email', type: 'email', unique: true }], 'Vendors')

  test('A table with no key column', async () => {
    const { siraj, table } = await vendors()
    const { plan } = await planInto(siraj, table.id, [['Name', 'Email'], ['Kovai', 'k@kovai.in']])
    expect(plan.mode.chosen).toBe('add')
    expect(plan.mode.offered).toEqual(['add', 'update', 'add-or-update'])
  })

  test('I choose a unique column to match on', async () => {
    const { siraj, table } = await vendors()
    const asked = await planInto(siraj, table.id, [['Name', 'Email'], ['Acme Traders', 'a@acme.in']], { mode: 'update' })
    expect(asked.plan.mode).toMatchObject({ chosen: 'update', matchColumnId: null, needsMatchColumn: true, matchOptions: [{ id: table.columns[1].id, name: 'Email' }] })
    expect(asked.plan.preview.canImport).toBe(false)
    const { line } = await importInto(siraj, table.id, [['Name', 'Email'], ['Acme Traders', 'a@acme.in']], { mode: 'update', matchColumnId: table.columns[1].id })
    expect(line.summary).toBe('1 updated')
  })

  test('Nothing to match on', async () => {
    const { siraj, table } = await products([{ Visitor: 'Ravi' }], [{ name: 'Visitor', type: 'text' }, { name: 'Purpose', type: 'text' }], 'Visits')
    const { plan } = await planInto(siraj, table.id, [['Visitor', 'Purpose'], ['Meena', 'Audit']])
    expect(plan.mode.offered).toEqual(['add'])
  })

  test('A blank cell keeps the value', async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price', 'Discount'], ['P-104', 777, null]])
    expect((await byCode(siraj, table.id)).rows['P-104']).toMatchObject({ Price: '777', Discount: '4' })
  })

  test('A blank stays blank', async () => {
    const { siraj, table } = await products()
    const { line } = await importInto(siraj, table.id, [['Code', 'Name', 'City'], ['P-500', 'New', null]], { mode: 'add' })
    expect(line.summary).toBe('1 added') // nothing flagged
    expect((await byCode(siraj, table.id)).rows['P-500'].City).toBeNull()
  })

  test('Unchanged rows', async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, priceList(codes(101, 10), (c) => (['P-101', 'P-102', 'P-103'].includes(c) ? 100 + Number(c.slice(2)) - 101 : 900)))
    expect(plan.preview.countsText).toBe('7 will be updated · 3 unchanged')
  })

  test('Letter case and spaces in a key', async () => {
    const { siraj, table } = await products()
    const { line } = await importInto(siraj, table.id, [['Code', 'Price'], ['p-104 ', 777]], { mode: 'update' })
    expect(line.summary).toBe('1 updated')
    expect((await byCode(siraj, table.id)).rows['P-104'].Price).toBe('777')
    // the update's history holds only what changed: the Price, never the match column (V7)
    const { db } = await harness()
    const [h] = await db.select().from(recordHistory).where(and(eq(recordHistory.tableId, table.id), eq(recordHistory.kind, 'updated')))
    expect(Object.keys(h.changes as object)).toEqual([String(table.columns.find((c) => c.name === 'Price')!.id)])
    // all spaces are ignored: "p 101 " matches P101, while P-101 and P101 differ
    const spaced = await products([{ Code: 'P101', Name: 'Bolt', Price: '1' }], undefined, 'Spaced')
    expect((await planInto(spaced.siraj, spaced.table.id, [['Code', 'Price'], ['p 101 ', 2], ['P-101', 3]], { mode: 'update' })).plan.preview.counts)
      .toEqual({ added: 0, updated: 1, unchanged: 0, toFix: 1 })
  })

  test('The stored spelling of the key stays', async () => {
    const { siraj, table } = await products()
    const { line } = await importInto(siraj, table.id, [['Code', 'Name', 'Price'], ['p-104 ', 'Product 104', 103]], { mode: 'update' })
    expect(line.summary).toBe('1 unchanged')
    expect((await byCode(siraj, table.id)).rows['P-104'].Code).toBe('P-104')
  })

  test('A blank key when adding', async () => {
    const { siraj, table } = await products()
    const { plan } = await planInto(siraj, table.id, [['Code', 'Name'], [null, 'Nameless'], ['P-500', 'Fine']], { mode: 'add' })
    expect(plan.preview.counts).toMatchObject({ added: 1, toFix: 1 })
    expect(plan.preview.grouped).toEqual(['Code: is blank (1)'])
  })

  test('A key that matches nothing', async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price'], ['P-101', 5], ['P-900', 6]], { mode: 'update' })
    expect((await waitingRow(siraj, table.id, 3)).row.problems).toEqual(['Code: “P-900” matches no row in Products'])
  })

  test('A blank key', async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price'], ['P-101', 5], [null, 6]], { mode: 'update' })
    expect((await waitingRow(siraj, table.id, 3)).row.problems).toEqual(['Code: is blank'])
  })

  test('The same key twice in the file', async () => {
    const { siraj, table } = await products()
    // spreadsheet rows: 2 P-150 (no match), 3 P-101, 4-9 P-102…P-107, 10 P-101 again
    const rows = [['Code', 'Price'], ['P-150', 1], ['P-101', 1], ...codes(102, 6).map((c) => [c, 1]), ['P-101', 2]]
    await importInto(siraj, table.id, rows, { mode: 'add-or-update' })
    expect((await waitingRow(siraj, table.id, 10)).row.problems).toEqual(['Code: “P-101” is also in row 3'])
  })

  test('An existing key when adding', async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Name'], ['P-101', 'Again'], ['P-777', 'Fresh']], { mode: 'add' })
    expect((await waitingRow(siraj, table.id, 2)).row.problems).toEqual(['Code: “P-101” already exists'])
  })

  test('A repeated unique value', async () => {
    const { siraj, table } = await vendors()
    await importInto(siraj, table.id, [['Name', 'Email'], ['Copycat', 'a@acme.in']], { mode: 'add' })
    expect((await waitingRow(siraj, table.id, 2)).row.problems).toEqual(['Email: “a@acme.in” already exists'])
  })
})

function tenProductsWith(f: (p: Record<string, string>, i: number) => Record<string, string>) {
  return Array.from({ length: 10 }, (_, i) => f({ Code: `P-${101 + i}`, Name: `Product ${101 + i}`, Price: String(100 + i) }, i))
}
