import { describe, expect, test } from 'bun:test'
import { grant, moduleNamed, person, tableNamed } from '../harness'
import { planFor } from '../imports'
import { suppliers, xlsx } from '../files'

const priceList = () => xlsx([['Code', 'Name', 'Price'], ['P-101', 'Widget', 120], ['P-102', 'Gadget', 80]])
const productColumns = [
  { name: 'Code', type: 'text' as const, key: true }, { name: 'Name', type: 'text' as const }, { name: 'Price', type: 'number' as const },
]

describe('Choose where the rows go', () => {
  test('Into a new table', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    await moduleNamed('Sales', [siraj])
    const { plan } = await planFor(siraj, 'suppliers-2026.xlsx', xlsx(suppliers()), { startedFromModuleId: purchasing.id })
    expect(plan.destination).toMatchObject({ kind: 'new', name: 'Suppliers', moduleId: purchasing.id, moduleName: 'Purchasing' })
  })

  test('I rename the new table', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'suppliers-2026.xlsx', xlsx(suppliers()), {
      startedFromModuleId: purchasing.id, destination: { kind: 'new', name: 'Vendors' },
    })
    expect(plan.destination).toMatchObject({ kind: 'new', name: 'Vendors', moduleName: 'Purchasing' })
  })

  test('I choose another module', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const sales = await moduleNamed('Sales', [siraj])
    const { plan } = await planFor(siraj, 'suppliers-2026.xlsx', xlsx(suppliers()), {
      startedFromModuleId: purchasing.id, destination: { kind: 'new', moduleId: sales.id },
    })
    expect(plan.destination).toMatchObject({ kind: 'new', name: 'Suppliers', moduleName: 'Sales' })
  })

  test('An existing table is chosen', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const products = await tableNamed(siraj, purchasing.id, 'Products', productColumns)
    const { plan } = await planFor(siraj, 'price-list.xlsx', priceList(), { startedFromModuleId: purchasing.id })
    expect(plan.destination).toMatchObject({ kind: 'existing', tableId: products.id, tableName: 'Products' })
  })

  test('I choose a new table instead', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    await tableNamed(siraj, purchasing.id, 'Products', productColumns)
    const { plan } = await planFor(siraj, 'price-list.xlsx', priceList(), { startedFromModuleId: purchasing.id, destination: { kind: 'new' } })
    expect(plan.destination).toMatchObject({ kind: 'new', name: 'Price list', moduleName: 'Purchasing' })
  })

  test('The same module ranks first', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const sales = await moduleNamed('Sales', [siraj])
    const inSales = await tableNamed(siraj, sales.id, 'Products', productColumns)
    const inPurchasing = await tableNamed(siraj, purchasing.id, 'Products', productColumns)
    const { plan } = await planFor(siraj, 'price-list.xlsx', priceList(), { startedFromModuleId: purchasing.id })
    expect(plan.destination).toMatchObject({ kind: 'existing', tableId: inPurchasing.id })
    expect(plan.destination.options.map((o) => o.tableId).slice(0, 2)).toEqual([inPurchasing.id, inSales.id])
  })

  test('I search for a table', async () => {
    const siraj = await person('Siraj')
    const sam = await person('Sam')
    const stores = await moduleNamed('Stores', [siraj])
    const sales = await moduleNamed('Sales', [siraj])
    const spares = await tableNamed(siraj, stores.id, 'Spare parts', productColumns)
    const salesSpares = await tableNamed(siraj, sales.id, 'Spares sold', productColumns)
    const viewOnly = await tableNamed(siraj, sales.id, 'Spare tyres', productColumns)
    await tableNamed(siraj, sales.id, 'Products', productColumns)
    await grant(spares.id, sam, ['view', 'add'])
    await grant(salesSpares.id, sam, ['view', 'edit'])
    await grant(viewOnly.id, sam, ['view'])
    const { data } = await sam.api.api.imports.destinations.get({ query: { q: 'spare' } })
    expect(data!.map((t) => t.name).sort()).toEqual(['Spare parts', 'Spares sold'])
    expect(data!.find((t) => t.name === 'Spare parts')!.moduleName).toBe('Stores')
  })

  test('The name is taken', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const existing = await tableNamed(siraj, purchasing.id, 'Suppliers', [{ name: 'Vendor', type: 'text' }])
    const { fileId, plan } = await planFor(siraj, 'vendor-list.xlsx', xlsx(suppliers()), {
      startedFromModuleId: purchasing.id, destination: { kind: 'new', name: 'Suppliers' },
    })
    expect(plan.destination.problem).toBe('Purchasing already has a table called Suppliers.')
    expect(plan.destination).toMatchObject({ offer: { tableId: existing.id, label: 'Import into Suppliers' } })
    expect(plan.preview.canImport).toBe(false)
    const { error } = await siraj.api.api.imports.post({ choices: { fileId, destination: { kind: 'new', name: 'Suppliers' } }, previewed: plan.stamp })
    expect((error?.value as { message: string }).message).toBe('Purchasing already has a table called Suppliers.')
  })
})
