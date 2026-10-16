/**
 * Never lose or silently change a value: A value is never blanked (4.6).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

function suppliers(row17: ExcelCell[]): ExcelCell[][] {
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= 21; row++) rows.push(row === 17 ? row17 : [`Supplier ${row}`, 4])
  return rows
}

async function setUp() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  return { siraj, purchasing }
}

test.group('Never lose or silently change a value', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('A value is never blanked', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet(suppliers(['Supplier 17', 'twelve'])),
      {
        '2': { type: 'whole_number' },
      }
    )
    const rating = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Rating' })
      .first()
    const [row] = await db.from('rows_to_fix').where('import_id', imp.id)
    assert.equal(row.row_number, 17)
    assert.deepEqual(row.current_cells[rating.id], { kind: 'text', text: 'twelve' })
    const records = await db.from(`data.t_${imp.tableId}`)
    assert.lengthOf(records, 19)
    assert.isFalse(records.some((r) => r[`c_${rating.id}`] === null))
  })
})
