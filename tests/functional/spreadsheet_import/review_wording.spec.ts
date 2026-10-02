/**
 * G6 of checkpoint 2: what the review and Rows to fix say in three corners.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { holdRows } from '#tests/support/waiting_rows'
import { BROWSER, review, upload } from '#tests/support/api_import'
import { buildSheet, buildWorkbook } from '#tests/support/workbook_builder'

async function setUp() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  return { siraj, purchasing }
}

test.group('G6: wording', (group) => {
  group.each.setup(resetState)

  test("G6: the preview lists value problems before the table's rules", async ({
    client,
    assert,
  }) => {
    const { siraj, purchasing } = await setUp()
    const uploaded = await upload(
      client,
      siraj,
      'suppliers.xlsx',
      buildSheet([
        ['Supplier name', 'Quantity'],
        [null, 4],
        ['Kovai', 2.5],
        ['Zen', 3],
      ])
    )
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
      columns: { 1: { required: true }, 2: { type: 'whole_number' as const } },
    }
    const { preview } = await review(client, siraj, draft, 'preview')
    assert.deepEqual(preview!.groups, ['Quantity: has decimals (1)', 'Supplier name: is blank (1)'])
  })

  test('G6: a notes sheet says it has no header row', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const uploaded = await upload(
      client,
      siraj,
      'suppliers.xlsx',
      buildWorkbook([
        { name: 'Read me', rows: [['How to use this file'], ['Keep the codes as they are']] },
        {
          name: 'Suppliers',
          rows: [
            ['Name', 'Code'],
            ['Acme', 'A-1'],
          ],
        },
        { name: 'Blank', rows: [] },
      ])
    )
    const reviewed = await review(
      client,
      siraj,
      {
        uploadId: uploaded.body().uploadId,
        revision: 1,
        moduleId: purchasing.id,
        browser: BROWSER,
      },
      'header'
    )
    assert.deepEqual(
      reviewed.sheets.map((s) => [s.name, s.summary]),
      [
        ['Read me', 'no header row'],
        ['Suppliers', '1 row'],
        ['Blank', 'empty'],
      ]
    )
  })

  test('G6: a column change waiting for an import says so', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      'Name',
      { name: 'City', type: 'single_choice', options: ['Chennai'] },
    ])
    await holdRows(siraj, table, 'vendors.xlsx', [{ Name: 'A', City: 'Pune' }])
    // An import into Suppliers holds its metadata row FOR SHARE until it commits.
    const running = await db.transaction()
    try {
      await running.from('data_tables').where('id', table.id).forShare().first()
      const response = await client
        .post(`/tables/${table.id}/rows-to-fix/fix`)
        .accept('json')
        .json({ kind: 'add_option', columnId: shape.columns[1].id, value: 'Pune' })
        .withCsrfToken()
        .loginAs(siraj)
      response.assertStatus(409)
      assert.equal(
        response.body().message,
        'An import into Suppliers is running; try again in a moment.'
      )
    } finally {
      await running.rollback()
    }
  }).timeout(20_000)
})
