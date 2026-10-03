import { describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { harness, moduleNamed, person, tableNamed } from '../harness'
import { planFor } from '../imports'
import { suppliers, xlsx } from '../files'

describe('Preview the import', () => {
  test('Everything fits', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(suppliers(40)), { startedFromModuleId: m.id })

    expect(plan.preview.countsText).toBe('40 will be added')
    expect(plan.preview.button).toBe('Import 40 rows')
    expect(plan.preview.canImport).toBe(true)
  })

  /** 40 suppliers: Supplier name, Code, Rating; spreadsheet row r is rows[r - 1]. */
  function sheet(edit: (rows: (string | number | null)[][]) => void = () => {}) {
    const rows: (string | number | null)[][] = [['Supplier name', 'Code', 'Rating']]
    for (let i = 1; i <= 40; i++) rows.push([`Supplier ${i}`, `SUP-${i}`, (i % 5) + 1])
    edit(rows)
    return rows
  }

  test('Rows that will need fixing', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = sheet((r) => { r[16][2] = 'n/a'; r[30][2] = 'n/a'; r[5][0] = null })
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows), { startedFromModuleId: m.id, columns: { '1': { required: true } } })
    expect(plan.preview.countsText).toBe('37 will be added · 3 will go to Rows to fix')
    expect(plan.preview.grouped).toEqual(["Rating: isn't a whole number (2)", 'Supplier name: is blank (1)'])
  })

  test('Rows left out', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = [['Supplier list 2026'], [], ...sheet().slice(0, 11)]
    rows.splice(6, 0, []); rows.splice(9, 0, [], [])
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows as never), { startedFromModuleId: m.id })
    expect(plan.header.row).toBe(3)
    expect(plan.preview.leftOut).toBe('Rows 1–2 above the header and 3 empty rows are not imported')
  })

  describe('Each left-out case', () => {
    async function leftOut(rows: unknown[][], header?: number) {
      const siraj = await person('Siraj')
      const m = await moduleNamed('Purchasing', [siraj])
      const { plan } = await planFor(siraj, 's.xlsx', xlsx(rows as never), { startedFromModuleId: m.id, ...(header ? { header: { row: header } } : {}) })
      return plan.preview.leftOut
    }
    const data = (n: number) => sheet().slice(1, 1 + n)
    test('Row 1 above the header', async () => expect(await leftOut([['Supplier list'], sheet()[0], ...data(3)])).toBe('Row 1 above the header is not imported'))
    test('3 empty rows', async () => expect(await leftOut([sheet()[0], data(1)[0], [], [], [], ...data(2)])).toBe('3 empty rows are not imported'))
    test('1 empty row', async () => expect(await leftOut([sheet()[0], data(1)[0], [], ...data(2)])).toBe('1 empty row is not imported'))
    test('Rows 1–2 above the header and 1 empty row', async () =>
      expect(await leftOut([['Supplier list'], [], sheet()[0], data(1)[0], [], ...data(2)])).toBe('Rows 1–2 above the header and 1 empty row are not imported'))
  })

  test('No row fits a new table', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const rows = sheet((r) => r.slice(1).forEach((row) => (row[2] = 'n/a')))
    const { plan } = await planFor(siraj, 'suppliers.xlsx', xlsx(rows), { startedFromModuleId: m.id, columns: { '3': { type: 'whole_number' } } })
    expect(plan.preview.countsText).toBe('No rows would be added; all 40 would go to Rows to fix.')
    expect(plan.preview.button).toBe('Create the table and send 40 rows to Rows to fix')
    expect(plan.preview.canImport).toBe(true)
  })

  test('I cancel', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const products = await tableNamed(siraj, m.id, 'Products', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }],
      [{ Code: 'P-1', Name: 'Bolt' }, { Code: 'P-2', Name: 'Nut' }])
    const { db } = await harness()
    const nextId = async () => (await db.execute<{ v: string }>(sql.raw(`select last_value as v from t_${products.id}_id_seq`))).rows[0].v
    const before = await nextId()
    const tablesBefore = (await db.execute<{ n: string }>(sql`select count(*) as n from tables`)).rows[0].n
    const file = xlsx([['Code', 'Name'], ['P-3', 'Washer'], ['P-4', 'Screw']])
    const { fileId, plan } = await planFor(siraj, 'products.xlsx', file, { startedFromModuleId: m.id })
    expect(plan.destination).toMatchObject({ kind: 'existing', tableId: products.id })
    await planFor(siraj, 'new.xlsx', file, { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Other' } })
    const { error } = await siraj.api.api.imports.files({ fileId }).delete()
    expect(error).toBeNull()
    // nothing has been created or changed, and the next record gets the number it would have got
    expect(await nextId()).toBe(before)
    expect((await db.execute<{ n: string }>(sql`select count(*) as n from tables`)).rows[0].n).toBe(tablesBefore)
    expect((await db.execute<{ n: string }>(sql`select count(*) as n from stored_files where id = ${fileId}`)).rows[0].n).toBe('0')
  })
})
