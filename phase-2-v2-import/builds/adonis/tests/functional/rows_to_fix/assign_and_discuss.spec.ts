/**
 * Rows to fix: Assign and discuss, and Who can fix (tasks.md 7.1).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import type User from '#models/user'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, importSheet, start } from '#tests/support/api_import'
import { makeTable } from '#tests/support/tables'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import type { RowsToFixPage } from '#shared/rows_to_fix'

/** Suppliers, with 4 rows from suppliers.xlsx waiting (Rating "n/a" on rows 3, 9, 17 and 20). */
async function suppliers(client: any) {
  const siraj = await makeUser('Siraj')
  const asha = await makeUser('Asha')
  const ravi = await makeUser('Ravi')
  const sam = await makeUser('Sam')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= 21; row++) {
    rows.push([`Supplier ${row}`, [3, 9, 17, 20].includes(row) ? 'n/a' : 4])
  }
  const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', buildSheet(rows), {
    2: { type: 'whole_number' },
  })
  await grantTable(asha, imp.tableId!, 'editor')
  await grantTable(ravi, imp.tableId!, 'editor')
  await grantTable(sam, imp.tableId!, 'viewer')
  const waiting = await db.from('rows_to_fix').where('import_id', imp.id).orderBy('row_number')
  return { siraj, asha, ravi, sam, imp, tableId: imp.tableId!, rowIds: waiting.map((r) => r.id) }
}

async function page(client: any, user: User, tableId: number, qs: Record<string, string> = {}) {
  const response = await client
    .get(`/tables/${tableId}`)
    .qs({ tab: 'rows-to-fix', ...qs })
    .withInertia()
    .loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps.rowsToFix as RowsToFixPage
}

function assign(client: any, user: User, tableId: number, rowIds: number[], assigneeId: number) {
  return client
    .post(`/tables/${tableId}/rows-to-fix/assign`)
    .accept('json')
    .json({ rowIds, assigneeId })
    .withCsrfToken()
    .loginAs(user)
}

test.group('Rows to fix: Assign and discuss', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('Assign rows', async ({ client, assert }) => {
    const { siraj, asha, tableId, rowIds } = await suppliers(client)
    const response = await assign(client, siraj, tableId, rowIds, asha.id)
    response.assertStatus(200)
    const mine = await page(client, asha, tableId, { assignee: 'me' })
    assert.deepEqual(
      mine.rows.map((r) => [r.rowNumber, r.assignedTo?.name]),
      [
        [3, 'Asha'],
        [9, 'Asha'],
        [17, 'Asha'],
        [20, 'Asha'],
      ]
    )
    const sirajs = await page(client, siraj, tableId, { assignee: 'me' })
    assert.lengthOf(sirajs.rows, 0)
  })

  test('Filter by person', async ({ client, assert }) => {
    const { siraj, asha, ravi, tableId, rowIds } = await suppliers(client)
    const toAsha = await assign(client, siraj, tableId, rowIds.slice(0, 2), asha.id)
    toAsha.assertStatus(200)
    const toRavi = await assign(client, siraj, tableId, rowIds.slice(2), ravi.id)
    toRavi.assertStatus(200)
    const ashas = await page(client, siraj, tableId, { assignee: String(asha.id) })
    assert.deepEqual(
      ashas.rows.map((r) => r.rowNumber),
      [3, 9]
    )
  })

  test('Only people who can fix', async ({ client, assert }) => {
    const { siraj, sam, tableId, rowIds } = await suppliers(client)
    const shown = await page(client, siraj, tableId)
    assert.includeMembers(
      shown.assignees.map((p) => p.name),
      ['Asha', 'Ravi', 'Siraj']
    )
    assert.notInclude(
      shown.assignees.map((p) => p.name),
      'Sam'
    )
    const refused = await assign(client, siraj, tableId, rowIds, sam.id)
    refused.assertStatus(422)
    assert.equal(refused.body().message, "Sam can't fix rows in Suppliers.")
  })

  test('H9: the assignee list leaves out people who lack a right the rows need', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table } = await makeTable(
      purchasing,
      'Products',
      siraj,
      [
        { name: 'Code', key: true },
        { name: 'Price', type: 'number' },
      ],
      [{ Code: 'P-1', Price: '1' }]
    )
    const ada = await makeUser('Ada')
    const ed = await makeUser('Ed')
    await grantTable(ada, table.id, { canView: true, canAdd: true })
    await grantTable(ed, table.id, 'editor')
    // Update rows only: Ada, who can add but not edit, can't fix them.
    const draft = await existingDraft(
      client,
      siraj,
      purchasing.id,
      table.id,
      'prices.xlsx',
      buildSheet([
        ['Code', 'Price'],
        ['P-1', 'abc'],
      ])
    )
    await finished(await start(client, siraj, draft))
    const shown = await page(client, siraj, table.id)
    const names = shown.assignees.map((p) => p.name)
    assert.include(names, 'Ed')
    assert.notInclude(names, 'Ada')
  })

  test('H11: a blank or overlong comment says why in plain words', async ({ client, assert }) => {
    const { siraj, rowIds } = await suppliers(client)
    const send = (body: string) =>
      client
        .post(`/rows-to-fix/${rowIds[0]}/comments`)
        .accept('json')
        .json({ body })
        .withCsrfToken()
        .loginAs(siraj)
    const blank = await send('   ')
    blank.assertStatus(422)
    assert.equal(blank.body().errors[0].message, 'Write a comment first.')
    const long = await send('x'.repeat(2001))
    long.assertStatus(422)
    assert.equal(long.body().errors[0].message, 'A comment can be at most 2,000 characters.')
  })

  test('Comment on a row', async ({ client, assert }) => {
    const { sam, tableId, rowIds } = await suppliers(client)
    const row17 = rowIds[2]
    const response = await client
      .post(`/rows-to-fix/${row17}/comments`)
      .accept('json')
      .json({ body: 'The right code is SUP-019' })
      .withCsrfToken()
      .loginAs(sam)
    response.assertStatus(200)
    const shown = await page(client, sam, tableId)
    const row = shown.rows.find((r) => r.id === row17)!
    assert.lengthOf(row.comments, 1)
    assert.equal(row.comments[0].by, 'Sam')
    assert.equal(row.comments[0].body, 'The right code is SUP-019')
    assert.isString(row.comments[0].at)
    const edit = await client
      .patch(`/rows-to-fix/${row17}`)
      .accept('json')
      .json({ cells: {}, version: 1 })
      .withCsrfToken()
      .loginAs(sam)
    edit.assertStatus(403)
  })
})

test.group('Rows to fix: Who can fix', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("A viewer can't fix", async ({ client, assert }) => {
    const { siraj, sam, tableId, rowIds } = await suppliers(client)
    const shown = await page(client, sam, tableId)
    assert.lengthOf(shown.rows, 4)
    assert.deepEqual(shown.can, { fix: false, changeColumns: false, assign: false, comment: true })
    const rating = shown.columns.find((c) => c.name === 'Rating')!
    const fix = await client
      .patch(`/rows-to-fix/${rowIds[0]}`)
      .accept('json')
      .json({ cells: { [rating.id]: '3' }, version: 1 })
      .withCsrfToken()
      .loginAs(sam)
    fix.assertStatus(403)
    const discard = await client
      .post(`/tables/${tableId}/rows-to-fix/discard`)
      .accept('json')
      .json({ rowIds: [rowIds[0]], reason: 'duplicate' })
      .withCsrfToken()
      .loginAs(sam)
    discard.assertStatus(403)
    const assigned = await assign(client, siraj, tableId, [rowIds[0]], sam.id)
    assigned.assertStatus(422)
    const comment = await client
      .post(`/rows-to-fix/${rowIds[0]}/comments`)
      .accept('json')
      .json({ body: 'Looks like a typo' })
      .withCsrfToken()
      .loginAs(sam)
    comment.assertStatus(200)
  })
})
