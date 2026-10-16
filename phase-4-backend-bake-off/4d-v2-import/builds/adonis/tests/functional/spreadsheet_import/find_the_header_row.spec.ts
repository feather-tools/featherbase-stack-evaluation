/**
 * Find the header row (tasks.md 3.2).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { BROWSER, review, upload } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

async function reviewOf(
  client: any,
  rows: ExcelCell[][],
  choices: { headerRow?: number | null } = {}
) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet(rows))
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId: purchasing.id,
    browser: BROWSER,
    ...choices,
  }
  return review(client, siraj, draft, 'preview')
}

const titled: ExcelCell[][] = [
  ['Supplier list 2026'],
  [],
  ['Supplier name', 'Code', 'City'],
  ['Acme Traders', 'SUP-001', 'Chennai'],
  ['Bharat Metals', 'SUP-002', 'Mumbai'],
  ['Kovai Tools', 'SUP-003', 'Pune'],
]

test.group('Find the header row', (group) => {
  group.each.setup(resetState)

  test('A title above the header', async ({ client, assert }) => {
    const reviewed = await reviewOf(client, titled)
    assert.equal(reviewed.headerRow, 3)
    assert.deepEqual(
      reviewed.columns!.map((c) => c.name),
      ['Supplier name', 'Code', 'City']
    )
  })

  test('I pick another row', async ({ client, assert }) => {
    const reviewed = await reviewOf(client, titled, { headerRow: 4 })
    assert.equal(reviewed.headerRow, 4)
    assert.deepEqual(
      reviewed.columns!.map((c) => c.name),
      ['Acme Traders', 'SUP-001', 'Chennai']
    )
    assert.deepEqual(reviewed.columns![0].samples, ['Bharat Metals', 'Kovai Tools'])
    assert.equal(reviewed.preview!.headline, '2 will be added')
  })

  test('No header row', async ({ client, assert }) => {
    const reviewed = await reviewOf(client, titled.slice(3), { headerRow: null })
    assert.isNull(reviewed.headerRow)
    assert.deepEqual(
      reviewed.columns!.map((c) => c.name),
      ['Column 1', 'Column 2', 'Column 3']
    )
    assert.equal(reviewed.columns![0].samples[0], 'Acme Traders')
    assert.equal(reviewed.preview!.headline, '3 will be added')
  })

  test('Blank or repeated headers', async ({ client, assert }) => {
    const reviewed = await reviewOf(client, [
      ['Name', null, 'Name'],
      ['Acme', 'x', 'Acme Traders'],
    ])
    assert.deepEqual(
      reviewed.columns!.map((c) => c.name),
      ['Name', 'Column 2', 'Name (2)']
    )
  })
})
