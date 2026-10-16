import { describe, expect, test } from 'bun:test'
import { moduleNamed, person, tableNamed } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { xlsx } from '../files'

async function setUp(rows: Record<string, string>[], withKey = true) {
  const siraj = await person('Siraj')
  const m = await moduleNamed('Sales', [siraj])
  const products = await tableNamed(siraj, m.id, 'Products',
    [{ name: 'Code', type: 'text', key: withKey, unique: withKey }, { name: 'Name', type: 'text' }].filter((c) => withKey || c.name !== 'Code') as never,
    rows)
  const byKeyOrName = (v: string) => products.recordIds[rows.findIndex((r) => r.Code === v || r.Name === v)]
  /** Read one cell into a column set to "Link to Products", as a new table's column. */
  async function read(cell: string) {
    const choices = { startedFromModuleId: m.id, destination: { kind: 'new' as const, name: `Orders ${Math.random()}` }, columns: { '2': { type: 'link' as const, settings: { linkTableId: products.id } } } }
    const file = xlsx([['Item', 'Product'], ['Order 1', cell]])
    const { plan } = await planFor(siraj, 'orders.xlsx', file, choices)
    const col = plan.columns[1]
    if (col.dontFit) return { stored: "doesn't fit", reason: col.misfits[0].reason }
    const { line } = await runImport(siraj, 'orders.xlsx', file, choices)
    const { rows: saved } = await recordsByName(siraj, line.tableId!)
    return { stored: saved[0].Product }
  }
  return { read, byKeyOrName }
}

describe('Links', () => {
  describe('Each link case', () => {
    test('P-104, key column Code with P-104: a link to P-104', async () => {
      const { read, byKeyOrName } = await setUp([{ Code: 'P-104', Name: 'Bolt' }])
      expect(await read('P-104')).toEqual({ stored: byKeyOrName('P-104') })
    })
    test('p-104, key column Code with P-104: a link to P-104', async () => {
      const { read, byKeyOrName } = await setUp([{ Code: 'P-104', Name: 'Bolt' }])
      expect(await read('p-104')).toEqual({ stored: byKeyOrName('P-104') })
    })
    test('Widget, no "Widget" in Code, display column Name with Widget: a link to Widget', async () => {
      const { read, byKeyOrName } = await setUp([{ Code: 'P-1', Name: 'Widget' }])
      expect(await read('Widget')).toEqual({ stored: byKeyOrName('Widget') })
    })
    test("Acme, no key column, two records whose Name is Acme: doesn't fit", async () => {
      const { read } = await setUp([{ Name: 'Acme' }, { Name: 'Acme' }], false)
      expect(await read('Acme')).toEqual({ stored: "doesn't fit", reason: 'matches more than one row in Products' })
    })
    test('P-104, one record with Code P-104 and another whose Name is P-104: the key wins', async () => {
      const { read, byKeyOrName } = await setUp([{ Code: 'X-1', Name: 'P-104' }, { Code: 'P-104', Name: 'Bolt' }])
      expect(await read('P-104')).toEqual({ stored: byKeyOrName('Bolt') })
    })
    test("12, a record whose internal number is 12 and no Code or Name \"12\": doesn't fit", async () => {
      const rows = Array.from({ length: 14 }, (_, i) => ({ Code: `P-${i + 1}`, Name: `Item ${i + 1}` }))
      const { read } = await setUp(rows)
      expect(await read('12')).toEqual({ stored: "doesn't fit", reason: 'matches no row in Products' })
    })
  })
})
