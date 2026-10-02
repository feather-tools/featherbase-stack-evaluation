import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, uploadFile } from '../harness'
import { suppliers, xlsx } from '../files'

describe('Choose a file', () => {
  test('A workbook with one sheet', async () => {
    const siraj = await person('Siraj')
    const purchasing = await moduleNamed('Purchasing', [siraj])
    const fileId = await uploadFile(siraj, 'suppliers.xlsx', xlsx(suppliers()))

    const { data, error } = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: purchasing.id })

    expect(error).toBeNull()
    expect(data!.steps[0]).toBe('header') // straight to choosing the header row: no sheet step
    expect(data!.file.sheets).toHaveLength(1)
  })
})
