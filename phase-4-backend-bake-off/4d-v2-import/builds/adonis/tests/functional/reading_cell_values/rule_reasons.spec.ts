/**
 * Reasons a value doesn't fit (tasks.md 5.6): the table's own rules, which
 * RecordStore decides against a real table. The value types' reasons are in
 * tests/unit/reading_cell_values/reasons.spec.ts.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { RecordStore, type RowWrite } from '#records/record_store'
import { describeProblems } from '#shared/messages'
import type { StoredValue } from '#shared/types'

type Case = {
  case: string
  action: RowWrite['action']
  rows: Record<string, StoredValue>[]
  problem: string
}

test.group("Reasons a value doesn't fit: the table's rules", (group) => {
  group.each.setup(resetState)

  test('Each reason')
    .with<Case[]>([
      {
        case: 'Required, blank',
        action: 'add',
        rows: [{ Code: 'P-201', Name: null }],
        problem: 'Name: is blank',
      },
      {
        case: 'Key, repeated in the file',
        action: 'add',
        rows: [
          { Code: 'P-201', Name: 'Bolt' },
          { Code: 'p-201', Name: 'Nut' },
        ],
        problem: 'Code: “p-201” is also in row 1',
      },
      {
        case: 'Unique, repeated in the file',
        action: 'add',
        rows: [
          { Code: 'P-201', Name: 'Bolt', Barcode: '7001' },
          { Code: 'P-202', Name: 'Nut', Barcode: '7001' },
        ],
        problem: 'Barcode: “7001” is also in row 1',
      },
      {
        case: 'Key, already in the table',
        action: 'add',
        rows: [{ Code: 'P-101', Name: 'Widget' }],
        problem: 'Code: “P-101” already exists',
      },
      {
        case: 'Unique, already in the table',
        action: 'add',
        rows: [{ Code: 'P-201', Name: 'Bolt', Barcode: '8901' }],
        problem: 'Barcode: “8901” already exists',
      },
      {
        case: 'Key, no match when updating',
        action: 'update',
        rows: [{ Code: 'P-900', Name: 'Ghost' }],
        problem: 'Code: “P-900” matches no row in Products',
      },
    ])
    .run(async ({ assert }, c) => {
      const siraj = await makeUser('Siraj')
      const purchasing = await makeModule('Purchasing')
      const { shape } = await makeTable(
        purchasing,
        'Products',
        siraj,
        [
          { name: 'Code', key: true },
          { name: 'Name', required: true },
          { name: 'Barcode', unique: true },
        ],
        [{ Code: 'P-101', Name: 'Widget', Barcode: '8901' }]
      )
      const writes: RowWrite[] = c.rows.map((row, i) => ({
        ref: i + 1,
        action: c.action,
        matchOn: shape.keyRef!,
        cells: new Map(
          shape.columns
            .filter((column) => column.name in row)
            .map((column) => [column.ref, { fits: true as const, value: row[column.name] }])
        ),
      }))
      const outcomes = await RecordStore.for(shape).check(writes)
      const last = outcomes.at(-1)!
      assert.equal(last.result, 'problems', c.case)
      assert.equal(last.result === 'problems' && describeProblems(last.problems), c.problem)
    })
})
