/**
 * Reasons a value doesn't fit: A row with two bad cells (4.5).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, importSheet, review, upload } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { describeProblems } from '#shared/messages'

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

test.group("Reasons a value doesn't fit", (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('A row with two bad cells', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const columns = { '1': { required: true }, '2': { type: 'whole_number' as const } }
    const file = buildSheet(suppliers([null, 'n/a']))
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', file)
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
      columns,
    }
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.equal(preview!.toFix, 1)
    assert.equal(preview!.headline, '19 will be added · 1 will go to Rows to fix')

    const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', file, columns)
    const [row] = await db.from('rows_to_fix').where('import_id', imp.id)
    assert.equal(row.row_number, 17)
    assert.equal(
      describeProblems(row.problems),
      "Rating: “n/a” isn't a whole number; Supplier name: is blank"
    )
  })
})
