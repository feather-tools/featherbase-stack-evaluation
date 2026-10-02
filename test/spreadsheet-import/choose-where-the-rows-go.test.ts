import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, uploadFile } from '../harness'
import { suppliers, xlsx } from '../files'

describe('Choose where the rows go', () => {
  test('Into a new table', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    await moduleNamed('Sales', [siraj])
    const fileId = await uploadFile(siraj, 'suppliers-2026.xlsx', xlsx(suppliers()))

    const { data } = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: purchasing.id })

    expect(data!.destination).toMatchObject({ kind: 'new', name: 'Suppliers', moduleId: purchasing.id, moduleName: 'Purchasing' })
  })
})
