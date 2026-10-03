import { describe, expect, test } from 'bun:test'
import { grant, person } from '../harness'
import { columnId, importSuppliers, rowsToFix, supplierRows, waitingRow } from './helpers'

async function setUp() {
  const t = await importSuppliers(supplierRows((r) => { for (const i of [3, 7, 11, 16]) r[i][2] = 'n/a' }), { columns: { '3': { type: 'whole_number' } } })
  const asha = await person('Asha')
  const sam = await person('Sam')
  await grant(t.tableId, asha, ['view', 'add', 'edit'])
  await grant(t.tableId, sam, ['view'])
  return { ...t, asha, sam }
}

describe('Assign and discuss', () => {
  test('Assign rows', async () => {
    const { siraj, asha, tableId } = await setUp()
    const ids = (await rowsToFix(siraj, tableId)).rows.map((r) => r.id)
    expect((await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: ids, userId: asha.id })).error).toBeNull()
    const { data } = await asha.api.api['assigned-to-me'].get()
    expect(data!.flatMap((t) => t.rows.map((r) => r.id)).sort()).toEqual([...ids].sort())
    expect(data![0].tableName).toBe('Suppliers')
  })

  test('Filter by person', async () => {
    const { siraj, asha, tableId } = await setUp()
    const ids = (await rowsToFix(siraj, tableId)).rows.map((r) => r.id)
    await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: ids.slice(0, 2), userId: asha.id })
    const hers = await rowsToFix(siraj, tableId, { assignee: asha.id })
    expect(hers.rows.map((r) => r.id)).toEqual(ids.slice(0, 2))
    expect(hers.rows[0].assignee).toBe('Asha')
  })

  test('Only people who can fix', async () => {
    const { siraj, sam, tableId } = await setUp()
    const { data } = await siraj.api.api.tables({ tableId })['rows-to-fix'].assignees.get()
    const names = data!.map((p) => p.name)
    expect(names).toContain('Asha')
    expect(names).not.toContain('Sam')
    const ids = (await rowsToFix(siraj, tableId)).rows.map((r) => r.id)
    const refused = await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: ids, userId: sam.id })
    expect((refused.error?.value as { message: string }).message).toBe("Sam can't fix rows in Suppliers.")
  })

  test('Comment on a row', async () => {
    const { sam, tableId } = await setUp()
    const { row, view } = await waitingRow(sam, tableId, 17)
    const { error } = await sam.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).comments.post({ body: 'The right code is SUP-019' })
    expect(error).toBeNull()
    const after = await waitingRow(sam, tableId, 17)
    expect(after.row.comments.map((c) => [c.by, c.body])).toEqual([['Sam', 'The right code is SUP-019']])
    expect(after.row.comments[0].atText).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}$/)
    // and Sam can't edit the row
    expect(after.row.canFix).toBe(false)
    const edit = await sam.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [columnId(view, 'Rating')]: '3' }, version: after.row.version })
    expect(edit.error?.status).toBe(403)
  })
})

describe('Who can fix', () => {
  test("A viewer can't fix", async () => {
    const { sam, tableId } = await setUp()
    const view = await rowsToFix(sam, tableId) // he sees Rows to fix
    expect(view.rows).toHaveLength(4)
    expect(view.rows.every((r) => !r.canFix)).toBe(true)
    expect(view.fixes).toEqual([])
    const discard = await sam.api.api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: [view.rows[0].id], reason: 'no' })
    expect(discard.error?.status).toBe(403)
    const assign = await sam.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: [view.rows[0].id], userId: sam.id })
    expect(assign.error?.status).toBe(403)
  })
})

describe('Who can fix', () => {
  test("Editing isn't enough to add", async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const asha = await person('Asha')
    await grant(tableId, asha, ['view', 'edit'])
    const { row, view } = await waitingRow(asha, tableId, 17)
    expect([row.action, row.canFix, row.canSave]).toEqual(['add', true, false])
    const rating = columnId(view, 'Rating')
    const { data, error } = await asha.api.api.tables({ tableId })['rows-to-fix']({ rowId: row.id }).patch({ cells: { [rating]: '3' }, version: row.version })
    expect(error).toBeNull()
    expect([data!.row.status, data!.row.cells[rating].shown, data!.row.fitsNow, data!.row.canSave]).toEqual(['open', '3', true, false]) // kept, no Save
    expect((await rowsToFix(siraj, tableId)).rows).toHaveLength(1)
    expect((await asha.api.api.tables({ tableId })['rows-to-fix'].discard.post({ rowIds: [row.id], reason: 'duplicate' })).error).toBeNull() // she can discard it
  })
})

describe('[technical] Assigning needs every right the rows need (V11)', () => {
  test('rows to be added are assigned only to people who can add; owners and admins can be assigned', async () => {
    const { siraj, tableId } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a' }))
    const asha = await person('Asha')
    await grant(tableId, asha, ['view', 'edit'])
    const admin = await person('Admin', { admin: true })
    const ids = (await rowsToFix(siraj, tableId)).rows.map((r) => r.id)
    const refused = await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: ids, userId: asha.id })
    expect((refused.error?.value as { message: string }).message).toBe("Asha can't add rows to Suppliers, and these rows are to be added.")
    for (const who of [siraj, admin]) expect((await siraj.api.api.tables({ tableId })['rows-to-fix'].assign.post({ rowIds: ids, userId: who.id })).error).toBeNull()
  })
})
