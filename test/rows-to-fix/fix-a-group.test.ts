import { describe, expect, test } from 'bun:test'
import { eq } from 'drizzle-orm'
import { recordHistory } from '../../src/server/db/schema'
import { grant, harness, person } from '../harness'
import { recordsByName } from '../imports'
import { importSuppliers, rowsToFix } from './helpers'

const sheet = (edit: (rows: (string | number | null)[][]) => void) => {
  const rows: (string | number | null)[][] = [['Supplier name', 'Quantity', 'City', 'Notes']]
  for (let i = 1; i <= 20; i++) rows.push([`Supplier ${i}`, i, ['Chennai', 'Mumbai'][i % 2], `note ${i}`])
  edit(rows)
  return rows
}
const types = { columns: { '2': { type: 'whole_number' as const }, '3': { type: 'single_choice' as const }, '4': { type: 'text' as const } } }

describe('Fix a group at once', () => {
  test('Round all', async () => {
    const { siraj, tableId } = await importSuppliers(sheet((r) => { r[1][1] = 3.5; r[2][1] = 2.5; r[3][1] = 4.25 }), types)
    const view = await rowsToFix(siraj, tableId)
    const fix = view.fixes.find((f) => f.kind === 'round')!
    expect(fix.label).toBe('Round all 3')
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: fix.kind, columnId: fix.columnId, code: fix.code } })
    expect(data).toEqual({ saved: 3, stillOpen: 0 })
    const { rows } = await recordsByName(siraj, tableId)
    expect(['Supplier 1', 'Supplier 2', 'Supplier 3'].map((n) => rows.find((r) => r['Supplier name'] === n)!.Quantity)).toEqual(['4', '3', '4'])
    const { db } = await harness()
    const notes = (await db.select().from(recordHistory).where(eq(recordHistory.tableId, tableId))).map((h) => h.note).filter(Boolean)
    expect(notes.sort()).toEqual(['Quantity rounded from 2.5', 'Quantity rounded from 3.5', 'Quantity rounded from 4.25'])
  })

  test('Add as an option', async () => {
    const { siraj, tableId } = await importSuppliers(sheet((r) => { r[1][2] = 'Pune'; r[2][2] = 'Pune' }), { columns: { ...types.columns, '3': { type: 'single_choice', settings: { options: ['Chennai', 'Mumbai'] } } } })
    const fix = (await rowsToFix(siraj, tableId)).fixes.find((f) => f.kind === 'add-option')!
    expect(fix.label).toBe('Add Pune as an option')
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: fix.kind, columnId: fix.columnId, code: fix.code, value: fix.value } })
    expect(data).toEqual({ saved: 2, stillOpen: 0 })
    const { table } = await recordsByName(siraj, tableId)
    expect(table.columns.find((c) => c.name === 'City')!.settings.options).toEqual(['Chennai', 'Mumbai', 'Pune'])
  })

  const fiveBlank = () => importSuppliers(sheet((r) => { for (const i of [2, 4, 6, 8, 10]) r[i][0] = null }), { columns: { ...types.columns, '1': { required: true } } })

  test('Fill all with a value', async () => {
    const { siraj, tableId } = await fiveBlank()
    const fix = (await rowsToFix(siraj, tableId)).fixes.find((f) => f.kind === 'fill')!
    expect(fix.label).toBe('Fill all with…')
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: 'fill', columnId: fix.columnId, code: fix.code, value: 'Unknown' } })
    expect(data).toEqual({ saved: 5, stillOpen: 0 })
    const { rows } = await recordsByName(siraj, tableId)
    expect(rows.filter((r) => r['Supplier name'] === 'Unknown')).toHaveLength(5)
  })

  test('Fill only the selected rows', async () => {
    const { siraj, tableId } = await fiveBlank()
    const view = await rowsToFix(siraj, tableId)
    const fix = view.fixes.find((f) => f.kind === 'fill')!
    const two = view.rows.slice(0, 2).map((r) => r.id)
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: 'fill', columnId: fix.columnId, code: fix.code, value: 'Unknown' }, rowIds: two })
    expect(data).toEqual({ saved: 2, stillOpen: 3 })
    expect((await rowsToFix(siraj, tableId)).rows).toHaveLength(3)
  })

  test('Make the column Long text', async () => {
    const { siraj, tableId } = await importSuppliers(sheet((r) => { r[5][3] = 'x'.repeat(300) }), types)
    const fix = (await rowsToFix(siraj, tableId)).fixes.find((f) => f.kind === 'long-text')!
    expect(fix.label).toBe('Make Notes Long text')
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: fix.kind, columnId: fix.columnId, code: fix.code } })
    expect(data).toEqual({ saved: 1, stillOpen: 0 })
    const { table } = await recordsByName(siraj, tableId)
    expect(table.columns.find((c) => c.name === 'Notes')!.type).toBe('long_text')
  })

  test("A fixer who can't change the table", async () => {
    const { siraj, tableId } = await importSuppliers(sheet((r) => { r[1][2] = 'Pune'; r[5][3] = 'x'.repeat(300) }), { columns: { ...types.columns, '3': { type: 'single_choice', settings: { options: ['Chennai', 'Mumbai'] } } } })
    const asha = await person('Asha')
    await grant(tableId, asha, ['view', 'add', 'edit'])
    expect((await rowsToFix(siraj, tableId)).fixes.map((f) => f.label).sort()).toEqual(['Add Pune as an option', 'Make Notes Long text'])
    expect((await rowsToFix(asha, tableId)).fixes.map((f) => f.label)).toEqual([])
    const { error } = await asha.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: 'long-text', columnId: (await rowsToFix(siraj, tableId)).fixes.find((f) => f.kind === 'long-text')!.columnId, code: 'too_long' } })
    expect(error?.status).toBe(403)
  })
})

describe('Fix a group at once', () => {
  test("Fill all with a value: the column's default is offered too (checkpoint 2, F20)", async () => {
    const { columns } = await import('../../src/server/db/schema')
    const { and, eq } = await import('drizzle-orm')
    const { siraj, tableId } = await importSuppliers(sheet((r) => { r[2][0] = null; r[4][0] = null }), { columns: { ...types.columns, '1': { required: true } } })
    const { db } = await harness()
    await db.update(columns).set({ defaultValue: 'Unknown supplier' }).where(and(eq(columns.tableId, tableId), eq(columns.name, 'Supplier name')))
    const fixes = (await rowsToFix(siraj, tableId)).fixes.filter((f) => f.kind === 'fill')
    expect(fixes.map((f) => f.label)).toEqual(['Fill all with…', 'Fill all with the default (Unknown supplier)'])
    const byDefault = fixes[1]
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].fixes.post({ fix: { kind: 'fill', columnId: byDefault.columnId, code: byDefault.code, useDefault: true } })
    expect(data).toEqual({ saved: 2, stillOpen: 0 })
    const { rows } = await recordsByName(siraj, tableId)
    expect(rows.filter((r) => r['Supplier name'] === 'Unknown supplier')).toHaveLength(2)
  })
})
