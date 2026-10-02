import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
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
})
