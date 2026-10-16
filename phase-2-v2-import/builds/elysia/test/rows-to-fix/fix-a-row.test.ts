import { describe, expect, test } from 'bun:test'
import { grant, harness, moduleNamed, person, waitForImport } from '../harness'
import { recordsByName, runImport } from '../imports'
import { xlsx } from '../files'
import { importInto, planInto, products } from '../spreadsheet-import/existing-table'
import { columnId, importSuppliers, rowsToFix, supplierRows, waitingRow } from './helpers'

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

describe('Fix a row', () => {
  test('A fixed row updates its record', async () => {
    const { products, importInto, byCode } = await import('../spreadsheet-import/existing-table')
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price'], ['P-104', 'abc']], { mode: 'update' })
    const { row, view } = await waitingRow(siraj, table.id, 2)
    expect(row.action).toBe('update')
    const { data } = await siraj.api.api.tables({ tableId: table.id })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Price')]: '120' }, version: row.version })
    expect(data!.row.status).toBe('updated')
    expect((await byCode(siraj, table.id)).rows['P-104']).toMatchObject({ Price: '120', Name: 'Product 104' })
  })

  test('A corrected key is matched again', async () => {
    const { products, importInto, byCode } = await import('../spreadsheet-import/existing-table')
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price'], ['P-900', 55]], { mode: 'update' })
    const { row, view } = await waitingRow(siraj, table.id, 2)
    expect(row.problems).toEqual(['Code: “P-900” matches no row in Products'])
    const { data } = await siraj.api.api.tables({ tableId: table.id })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Code')]: 'P-104' }, version: row.version })
    expect(data!.row.status).toBe('updated')
    expect((await byCode(siraj, table.id)).rows['P-104'].Price).toBe('55')
  })
})

describe('Fix a row', () => {
  test('Fixing while an import runs', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const s = await harness()
    // another import into Suppliers holds the table until it's let go
    let letGo = () => {}
    let holding = false
    s.faults.afterBatch = () => new Promise<void>((resolve) => { holding = true; letGo = resolve })
    const more = [['Supplier name', 'Code', 'Rating'], ['Supplier 99', 'SUP-099', 2]]
    const started = planInto(siraj, tableId, more, { mode: 'add' }).then(({ fileId, plan }) =>
      siraj.api.api.imports.post({ choices: { fileId, destination: { kind: 'existing', tableId }, mode: 'add' }, previewed: plan.stamp }))
    try {
      const { importId } = (await started).data!
      for (let i = 0; i < 200 && !holding; i++) await Bun.sleep(25)
      const { row, view } = await waitingRow(siraj, tableId, 17)
      const rating = columnId(view, 'Rating')
      const fix = (version: number) => siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3' }, version })
      // the import doesn't let go within a few seconds: I'm told, and nothing is saved
      const refused = await fix(row.version)
      expect([refused.error?.status as number, (refused.error?.value as { message: string }).message]).toEqual([423, 'An import into Suppliers is running; try again in a moment.'])
      expect((await waitingRow(siraj, tableId, 17)).row.status).toBe('open')
      // the import lets go a moment after I fix the row: the fix is saved as soon as it does
      const pending = fix(row.version)
      await Bun.sleep(500)
      s.faults.afterBatch = undefined
      letGo()
      const { data, error } = await pending
      expect(error).toBeNull()
      expect(data!.row.status).toBe('added')
      await waitForImport(siraj, importId)
    } finally {
      s.faults.afterBatch = undefined
      letGo()
    }
  }, 30_000)
})

describe('Fix a row', () => {
  test('A row that starts to fit', async () => {
    const { siraj, table } = await products()
    await importInto(siraj, table.id, [['Code', 'Price'], ['P-900', 5]], { mode: 'update' })
    const before = (await rowsToFix(siraj, table.id)).rows[0]
    expect(before.problems).toEqual(['Code: “P-900” matches no row in Products'])
    // someone then adds P-900
    await importInto(siraj, table.id, [['Code', 'Name'], ['P-900', 'Spring']], { mode: 'add' })
    const after = (await rowsToFix(siraj, table.id)).rows.find((r) => r.id === before.id)!
    expect([after.status, after.problems, after.fitsNow, after.canSave]).toEqual(['open', [], true, true]) // "Fits now" with "Save"
    const { total } = await recordsByName(siraj, table.id)
    expect(total).toBe(11) // not saved until someone chooses Save
  })

  test('Typed text is read as the import read it', async () => {
    // the importer's own order is month/day, but the file's text dates are day/month
    const siraj = await person('Siraj', { dateOrder: 'month/day' })
    const m = await moduleNamed('Purchasing', [siraj])
    const file = [['Supplier name', 'Since'], ['Acme', '25/12/2020'], ['Bharat', '13/01/2021'], ['Kovai', '31/31/2020']]
    const { line } = await runImport(siraj, 'since.xlsx', xlsx(file), { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Suppliers' }, columns: { '2': { type: 'date' } } })
    const tableId = line.tableId!
    const { row, view } = await waitingRow(siraj, tableId, 4)
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Since')]: '11/02/2021' }, version: row.version })
    expect(data!.row.status).toBe('added')
    const { rows } = await recordsByName(siraj, tableId)
    expect(rows.find((r) => r['Supplier name'] === 'Kovai')!.Since).toBe('2021-02-11')
  })

  test('Someone else changed the row', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const asha = await person('Asha')
    await grant(tableId, asha, ['view', 'add', 'edit'])
    const { row, view } = await waitingRow(siraj, tableId, 17) // I start editing row 17
    const rating = columnId(view, 'Rating')
    await asha.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: 'x' }, version: row.version }) // Asha saves it
    const mine = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3' }, version: row.version })
    expect([mine.error?.status as number, (mine.error?.value as { message: string }).message])
      .toEqual([409, "Asha changed this row while you were editing it. Your change wasn't saved."])
    expect((await waitingRow(siraj, tableId, 17)).row.cells[rating].shown).toBe('x') // the row as it is now
  })
})

describe('[technical] The conflict names whoever last changed the row (F36)', () => {
  async function editedBySiraj() {
    const t = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const ravi = await person('Ravi')
    await grant(t.tableId, ravi, ['view', 'add', 'edit'])
    const { row, view } = await waitingRow(t.siraj, t.tableId, 17)
    const rating = columnId(view, 'Rating')
    // my own edit, which leaves the row open; my page now holds its new version
    const mine = (await t.siraj.api.api.tables({ tableId: t.tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3.5' }, version: row.version })).data!.row
    const save = () => t.siraj.api.api.tables({ tableId: t.tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3' }, version: mine.version })
    const said = async () => ((await save()).error?.value as { message: string }).message
    return { ...t, ravi, row, view, said }
  }
  const byRavi = "Ravi changed this row while you were editing it. Your change wasn't saved."

  test('an assignment', async () => {
    const { ravi, tableId, row, said } = await editedBySiraj()
    await ravi.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: [row.id], userId: ravi.id })
    expect(await said()).toBe(byRavi)
  })

  test('a discard', async () => {
    const { ravi, tableId, row, said } = await editedBySiraj()
    await ravi.api.api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: [row.id], reason: 'duplicate' })
    expect(await said()).toBe(byRavi)
  })

  test('a group fix', async () => {
    const { ravi, tableId, said } = await editedBySiraj()
    const fix = (await rowsToFix(ravi, tableId)).fixes.find((f) => f.kind === 'round')! // my 3.5 has decimals: "Round all"
    expect((await ravi.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: 'round', columnId: fix.columnId, code: fix.code } })).error).toBeNull()
    expect(await said()).toBe(byRavi)
  })

  test('an undo', async () => {
    // an import into an existing table: undo discards its waiting rows
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Price'], ['P-801', 'abc']], { mode: 'add' })
    const row = (await rowsToFix(siraj, table.id)).rows[0]
    const price = String(table.columns.find((c) => c.name === 'Price')!.id)
    const mine = (await siraj.api.api.tables({ tableId: table.id })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [price]: 'x' }, version: row.version })).data!.row
    const ravi = await person('Ravi', { admin: true })
    expect((await ravi.api.api.tables({ tableId: table.id }).imports({ importId }).undo.post()).error).toBeNull()
    const res = await siraj.api.api.tables({ tableId: table.id })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [price]: '5' }, version: mine.version })
    expect((res.error?.value as { message: string }).message).toBe(byRavi)
  })
})
