/**
 * design.md §2.4 (asked for on checkpoint 2): the unique index has the last
 * word. A row whose key another save committed after this one was checked
 * comes back as "already exists", never a 500.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { resetState } from '#tests/support/state'
import { grantTable, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { holdRows } from '#tests/support/waiting_rows'
import { RecordStore, type RowWrite } from '#records/record_store'
import { RowsToFix } from '#rows_to_fix/rows_to_fix'
import { actorFor } from '#access/actor'
import { describeProblems } from '#shared/messages'
import type { TableShape } from '#tables/types'
import type User from '#models/user'

const write = (shape: TableShape, ref: number, code: string, name = 'Item'): RowWrite => ({
  ref,
  action: 'add',
  cells: new Map([
    [shape.columns[0].ref, { fits: true, value: code }],
    [shape.columns[1].ref, { fits: true, value: name }],
  ]),
})

async function products() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  const made = await makeTable(purchasing, 'Products', siraj, [{ name: 'Code', key: true }, 'Name'])
  return { siraj, ...made }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Saves ZZ-1 in a transaction that stays open while `meanwhile` starts,
 * then commits it, whatever happens: an open transaction would hold its
 * locks and stop the suite's teardown.
 */
async function whileZZ1IsBeingSaved<T>(
  shape: TableShape,
  by: User,
  meanwhile: () => Promise<T>
): Promise<T> {
  const first: TransactionClientContract = await db.transaction()
  let started: Promise<T> | undefined
  try {
    await RecordStore.for(shape, first).save([write(shape, 1, 'ZZ-1')], by)
    started = meanwhile()
    // Keep a rejection from going unhandled while the first save commits.
    started.catch(() => {})
    await pause(300)
  } finally {
    await first.commit()
  }
  return started
}

test.group('Saved at the same moment', (group) => {
  group.each.setup(resetState)

  test('a row whose key was saved by someone else at the same moment already exists', async ({
    assert,
  }) => {
    const { siraj, shape } = await products()
    // The second save checks before the first commits, so it can't see ZZ-1;
    // its insert then waits on the unique index until the first commits.
    const outcomes = await whileZZ1IsBeingSaved(shape, siraj, () =>
      db.transaction((trx) =>
        RecordStore.for(shape, trx).save(
          [write(shape, 1, 'zz-1', 'Other'), write(shape, 2, 'ZZ-2', 'Fine')],
          siraj
        )
      )
    )
    assert.equal(outcomes[0].result, 'problems')
    assert.equal(
      outcomes[0].result === 'problems' && describeProblems(outcomes[0].problems),
      'Code: “zz-1” already exists'
    )
    assert.equal(outcomes[1].result, 'added')
    const code = shape.columns[0].physical!
    const rows = await db.from(`data.${shape.physical}`).orderBy('id').select(code)
    assert.deepEqual(
      rows.map((r) => r[code]),
      ['ZZ-1', 'ZZ-2']
    )
  })

  test('two people fixing rows with the same key at once: the second row keeps waiting', async ({
    assert,
  }) => {
    const { siraj, table, shape } = await products()
    const asha = await makeUser('Asha')
    await grantTable(asha, table.id, 'editor')
    // One waiting row: its Code (the key) is blank.
    await holdRows(siraj, table, 'products.xlsx', [{ Name: 'Bolt' }])
    const [waiting] = await db.from('rows_to_fix').where('table_id', table.id)
    // Siraj's save of ZZ-1 is still in flight when Asha fixes the row with zz-1.
    const row = await whileZZ1IsBeingSaved(shape, siraj, () =>
      RowsToFix.edit(
        actorFor(asha),
        waiting.id,
        { [shape.columns[0].id!]: 'zz-1' },
        waiting.version
      )
    )
    assert.equal(row.status, 'open')
    assert.equal(row.problems, 'Code: “zz-1” already exists')
    assert.equal(row.cells[shape.columns[0].id!], 'zz-1')
  })
})
