import { describe, expect, test } from 'bun:test'
import { grant, moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'
import { products } from './existing-table'

const priceList = () => xlsx([['Code', 'Name', 'Price', 'Notes'], ['P-101', 'Bolt', 5, 'x'], ['P-999', 'New', 6, 'y']])
const message = (e: { value: unknown } | null) => (e?.value as { message?: string } | undefined)?.message

describe('Who can import', () => {
  async function samWith(rights: Parameters<typeof grant>[2]) {
    const t = await products()
    const sam = await person('Sam')
    await grant(t.table.id, sam, rights)
    return { ...t, sam }
  }

  test('View only', async () => {
    const { sam, table } = await samWith(['view'])
    const { plan } = await planFor(sam, 'price-list.xlsx', priceList(), { startedFromModuleId: table.moduleId }).catch(() => ({ plan: null }))
    if (plan) expect(plan.destination.options.map((o) => o.tableId)).not.toContain(table.id)
    const { data } = await sam.api.api.imports.destinations.get({ query: { q: 'Products' } })
    expect(data!.map((t) => t.tableId)).not.toContain(table.id)
    const fileId = (await sam.api.api.imports.files.post({ file: new File([priceList() as Uint8Array<ArrayBuffer>], 'p.xlsx') })).data!.fileId
    const direct = await sam.api.api.imports.plan.post({ fileId, destination: { kind: 'existing', tableId: table.id } })
    expect(message(direct.error)).toBe("You can't import into this table.")
  })

  test("Can't change columns", async () => {
    const { sam, table } = await samWith(['view', 'add'])
    const { plan } = await planFor(sam, 'price-list.xlsx', priceList(), { destination: { kind: 'existing', tableId: table.id } })
    expect(plan.canAddColumns).toBe(false) // "Add as a new column" isn't offered
    expect(plan.columns[3]).toMatchObject({ header: 'Notes', action: 'skip' }) // Notes can only be skipped
    const fileId = (await sam.api.api.imports.files.post({ file: new File([priceList() as Uint8Array<ArrayBuffer>], 'p.xlsx') })).data!.fileId
    const added = await sam.api.api.imports.plan.post({ fileId, destination: { kind: 'existing', tableId: table.id }, columns: { '4': { action: 'add' } } })
    expect(message(added.error)).toBe("You can't change the columns of Products.")
  })

  test("Can't create tables", async () => {
    const owner = await person('Owner')
    const purchasing = await moduleNamed('Purchasing', [owner])
    const sales = await moduleNamed('Sales')
    const sam = await person('Sam')
    const { db } = await (await import('../harness')).harness()
    const { moduleGrants } = await import('../../src/server/db/schema')
    await db.insert(moduleGrants).values({ moduleId: sales.id, userId: sam.id, canCreateTables: true })
    const { plan } = await planFor(sam, 'suppliers.xlsx', xlsx([['Name', 'City'], ['a', 'b']]), { startedFromModuleId: purchasing.id })
    expect(plan.destination.modules.map((m) => m.name)).toEqual(['Sales']) // "A new table" isn't offered in Purchasing
    expect(plan.destination).toMatchObject({ kind: 'new', moduleName: 'Sales' })
    const fileId = (await sam.api.api.imports.files.post({ file: new File([xlsx([['A', 'B'], [1, 2]]) as Uint8Array<ArrayBuffer>], 's.xlsx') })).data!.fileId
    const refused = await sam.api.api.imports.plan.post({ fileId, destination: { kind: 'new', moduleId: purchasing.id } })
    expect(message(refused.error)).toBe("You can't create tables in Purchasing.")
  })

  test('Edit but not add', async () => {
    const { sam, table } = await samWith(['view', 'edit'])
    const { plan } = await planFor(sam, 'price-list.xlsx', priceList(), { destination: { kind: 'existing', tableId: table.id } })
    expect(plan.mode.offered).toEqual(['update'])
  })

  test('No right to edit', async () => {
    const { sam, table } = await samWith(['view', 'add'])
    const { plan } = await planFor(sam, 'price-list.xlsx', priceList(), { destination: { kind: 'existing', tableId: table.id } })
    expect(plan.mode.offered).toEqual(['add'])
    expect(plan.mode.chosen).toBe('add')
  })

  test('I own the table I create', async () => {
    const asha = await person('Asha')
    const m = await moduleNamed('Purchasing', [asha])
    const { line } = await (await import('../imports')).runImport(asha, 'suppliers.xlsx', xlsx([['Name', 'City'], ['Acme', 'Chennai']]), { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Suppliers' } })
    const { data } = await asha.api.api.tables({ tableId: line.tableId! }).get()
    expect([data!.ownerId, data!.rights.own]).toEqual([asha.id, true])
  })
})
