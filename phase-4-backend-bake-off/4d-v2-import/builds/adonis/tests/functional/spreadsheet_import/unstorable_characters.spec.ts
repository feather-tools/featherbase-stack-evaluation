/**
 * G2 (checkpoint 2): a character the database can't store (NUL) sends its
 * row to Rows to fix, keeping the cell as it was, instead of failing the
 * import or the edit.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { describeProblems } from '#shared/messages'

async function importNul(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const csv = Buffer.from('Name,Code\nAcme,x\u0000y\nKovai,K-1\n', 'utf8')
  const imp = await importSheet(client, siraj, purchasing.id, 'nul.csv', csv)
  return { siraj, imp }
}

test.group('G2: characters that cannot be stored', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('G2: a NUL in a CSV cell sends its row to Rows to fix', async ({ client, assert }) => {
    const { imp } = await importNul(client)
    assert.equal(imp.status, 'done')
    assert.equal(imp.added, 1)
    assert.equal(imp.sentToFix, 1)
    const [row] = await db.from('rows_to_fix').where('import_id', imp.id)
    assert.equal(describeProblems(row.problems), "Code: “x␀y” has a character that can't be stored")
    assert.deepEqual(row.original_cells[1], { kind: 'text', text: 'x\u0000y' })
  })

  test('G2: a NUL typed into a waiting row keeps it waiting', async ({ client, assert }) => {
    const { siraj, imp } = await importNul(client)
    const [row] = await db.from('rows_to_fix').where('import_id', imp.id)
    const code = await db
      .from('data_columns')
      .where({ table_id: imp.tableId!, name: 'Code' })
      .first()
    const response = await client
      .patch(`/rows-to-fix/${row.id}`)
      .accept('json')
      .json({ cells: { [code.id]: 'a\u0000b' }, version: row.version })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(200)
    assert.equal(response.body().row.status, 'open')
    assert.equal(response.body().row.problems, "Code: “a␀b” has a character that can't be stored")
  })
})
