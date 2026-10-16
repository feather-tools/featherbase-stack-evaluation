// Technical checks from checkpoint 2 (F15-F19, F21), no scenario.
import { describe, expect, test } from 'bun:test'
import * as XLSX from 'xlsx'
import { and, eq } from 'drizzle-orm'
import { recordHistory, user } from '../../src/server/db/schema'
import { harness, moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { excelDate, xlsx } from '../files'
import { columnId, importSuppliers, supplierRows, waitingRow } from '../rows-to-fix/helpers'
import { importInto, products } from '../spreadsheet-import/existing-table'

const message = (e: { value: unknown } | null) => (e?.value as { message?: string } | undefined)?.message

/** A workbook whose cell B2 holds a formula with no saved value, exactly as openpyxl writes it. */
function openpyxlFormulaWithoutValue(): Uint8Array {
  const base = xlsx([['Price', 'Doubled'], [120, 0], [80, 0]])
  const zip = XLSX.CFB.read(base, { type: 'array' })
  const entry = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')!
  const xml = new TextDecoder().decode(entry.content as Uint8Array)
  // openpyxl: <c r="B2"><f>A2*2</f><v /></c>; replace SheetJS's cached zero for B2 and B3
  const patched = xml.replace(/<c r="B2"[^>]*>.*?<\/c>/, '<c r="B2"><f>A2*2</f><v /></c>').replace(/<c r="B3"[^>]*>.*?<\/c>/, '<c r="B3"><f>A3*2</f><v></v></c>')
  expect(patched).toContain('<f>A2*2</f><v /></c>')
  entry.content = new TextEncoder().encode(patched)
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'array', fileType: 'zip' }) as ArrayBuffer)
}

describe('[technical] Checkpoint 2', () => {
  test('F15: profile settings refuse an unknown time zone or country, and stored bad ones never give a 500', async () => {
    const siraj = await person('Siraj')
    const tz = await siraj.api.api.me.settings.patch({ timeZone: 'Mars/Olympus' })
    expect([tz.error?.status, message(tz.error)]).toEqual([422, '"Mars/Olympus" isn\'t a time zone.'])
    const country = await siraj.api.api.me.settings.patch({ country: 'ZZ' })
    expect([country.error?.status, message(country.error)]).toEqual([422, '"ZZ" isn\'t a country.'])
    // values stored before this check, or written elsewhere, fall back to the browser's
    const { db } = await harness()
    await db.update(user).set({ timeZone: 'Mars/Olympus', country: 'ZZ' }).where(eq(user.id, siraj.id))
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'm.xlsx', xlsx([['Met', 'Phone'], [excelDate(2026, 3, 1, 9, 15), '044-2345 6789']]), { startedFromModuleId: m.id })
    expect(plan.columns[0].reading.timeZone).toBe('UTC')
    expect((await siraj.api.api.me.get()).data!.reading).toMatchObject({ timeZone: 'UTC' })
  })

  test('F16: a formula saved without a value, as openpyxl writes it, has no saved value', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'openpyxl.xlsx', openpyxlFormulaWithoutValue(), { startedFromModuleId: m.id, columns: { '2': { type: 'number' } } })
    expect(plan.columns[1].fitText).toBe("2 of 2 don't fit")
    expect(plan.columns[1].misfits.map((x) => x.reason)).toEqual(['has no saved value', 'has no saved value'])
  })

  test('F17: a stale edit is refused and overwrites nothing', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    const supplier = columnId(view, 'Supplier name')
    await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [supplier]: 'First edit' }, version: row.version })
    const stale = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [supplier]: 'Stale edit' }, version: row.version })
    expect([stale.error?.status as number, message(stale.error)]).toEqual([409, "Siraj changed this row while you were editing it. Your change wasn't saved."]) // names who saved it (spec 80c8cec)
    expect((await waitingRow(siraj, tableId, 17)).row.cells[supplier].shown).toBe('First edit')
  })

  test('F18: a record added from Rows to fix carries its import on its history', async () => {
    const { siraj, tableId, importId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const { row, view } = await waitingRow(siraj, tableId, 17)
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Rating')]: '3' }, version: row.version })
    const { db } = await harness()
    const [h] = await db.select().from(recordHistory).where(and(eq(recordHistory.tableId, tableId), eq(recordHistory.recordId, data!.row.recordId!)))
    expect(h.importId).toBe(importId)
  })

  test('F19: validation wording for path and query values, unions and minimums', async () => {
    const siraj = await person('Siraj')
    expect(message((await siraj.api.api.imports({ importId: 0 }).get()).error)).toBe('Check the request: importId must be at least 1.')
    const { table } = await products(undefined, undefined, 'Products', siraj)
    expect(message((await siraj.api.api.tables({ tableId: table.id }).records.get({ query: { limit: 0 } })).error)).toBe('Check the request: limit must be at least 1.')
    expect(message((await siraj.api.api.imports.plan.post({ fileId: 1, columns: { '1': { type: 'banana' as never } } } as never)).error))
      .toBe("Check the request: columns.1.type isn't one of the allowed values.")
    expect(message((await siraj.api.api.imports.destinations.get({ query: { q: 'x'.repeat(101) } })).error)).toBe('Check the request: q is too long.')
  })

  test('F21: when an existing table is chosen, the plan says which column choices it ignored', async () => {
    const { siraj, table } = await products()
    const { plan } = await planFor(siraj, 'p.xlsx', xlsx([['Code', 'Price'], ['P-101', 5]]), {
      destination: { kind: 'existing', tableId: table.id }, columns: { '2': { name: 'Cost', type: 'currency' } },
    })
    expect(plan.ignored).toEqual(['Price keeps the name and type it has in Products.'])
    void importInto
  })
})
