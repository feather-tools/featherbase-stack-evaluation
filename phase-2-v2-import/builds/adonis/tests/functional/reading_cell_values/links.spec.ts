/**
 * Reading cell values: Links (tasks.md 3.5). Each case reads into a Link
 * column whose linked table is a real table, so the link index is loaded
 * from the database as an import loads it.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { loadLinkIndex } from '#records/link_index'
import { decideReading, readCell } from '#values/main'
import { reasonText } from '#shared/messages'
import { INDIA } from '#tests/support/read_cells'

type Case = {
  cell: string
  key: boolean
  records: Record<string, string>[]
  linksTo?: Record<string, string>
  reason?: string
}

test.group('Reading cell values: Links', (group) => {
  group.each.setup(resetState)

  test('Each link case')
    .with<Case[]>([
      {
        cell: 'P-104',
        key: true,
        records: [{ Code: 'P-104', Name: 'Widget' }],
        linksTo: { Code: 'P-104' },
      },
      {
        cell: 'p-104',
        key: true,
        records: [{ Code: 'P-104', Name: 'Widget' }],
        linksTo: { Code: 'P-104' },
      },
      {
        cell: 'Widget',
        key: true,
        records: [{ Code: 'P-104', Name: 'Widget' }],
        linksTo: { Name: 'Widget' },
      },
      {
        cell: 'Acme',
        key: false,
        records: [
          { Code: 'A-1', Name: 'Acme' },
          { Code: 'A-2', Name: 'Acme' },
        ],
        reason: 'matches more than one row in Products',
      },
      {
        cell: 'P-104',
        key: true,
        records: [
          { Code: 'P-104', Name: 'Widget' },
          { Code: 'P-200', Name: 'P-104' },
        ],
        linksTo: { Code: 'P-104' },
      },
      {
        cell: '12',
        key: true,
        records: Array.from({ length: 12 }, (_, i) => ({
          Code: `P-${i + 1}x`,
          Name: `Item ${i + 1}`,
        })),
        reason: 'matches no row in Products',
      },
    ])
    .run(async ({ assert }, c) => {
      const owner = await makeUser('Siraj')
      const module = await makeModule('Sales')
      const { table, shape } = await makeTable(
        module,
        'Products',
        owner,
        [{ name: 'Code', key: c.key }, 'Name'],
        c.records
      )
      if (!c.key) {
        table.displayColumnId = shape.columns.find((col) => col.name === 'Name')!.id!
        await table.save()
      }
      const column = {
        name: 'Product',
        type: 'link' as const,
        required: false,
        unique: false,
        linkTableId: table.id,
      }
      const cell = { kind: 'text' as const, text: c.cell }
      const read = readCell(
        cell,
        column,
        decideReading([cell], column, INDIA, {}),
        await loadLinkIndex(table.id)
      )
      if (c.reason) {
        assert.deepEqual(read.fits ? null : reasonText(read.reason), c.reason)
        return
      }
      assert.isTrue(read.fits)
      const [field, value] = Object.entries(c.linksTo!)[0]
      const expected = c.records.findIndex((r) => r[field] === value) + 1
      assert.equal(read.fits && read.value, expected)
    })
})
