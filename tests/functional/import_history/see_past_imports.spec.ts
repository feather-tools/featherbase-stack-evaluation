/**
 * See past imports (tasks.md 6.1).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { existingDraft, finished, importSheet, start } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'
import { undoneText } from '#shared/history'
import type { ImportLine } from '#shared/history'

async function historyOf(client: any, user: any, tableId: number) {
  const response = await client
    .get(`/tables/${tableId}`)
    .qs({ tab: 'imports' })
    .withInertia()
    .loginAs(user)
  response.assertStatus(200)
  return response.inertiaProps.imports as ImportLine[]
}

/** "Products" with P-101 … P-110, and a price list import: 8 updates, 2 added, 1 to fix. */
async function productsImport(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  const { table } = await makeTable(
    purchasing,
    'Products',
    siraj,
    [
      { name: 'Code', key: true },
      { name: 'Price', type: 'currency', currency: 'INR', decimalPlaces: 2 },
    ],
    Array.from({ length: 10 }, (_, i) => ({ Code: `P-${101 + i}`, Price: '100.00' }))
  )
  const rows: any[][] = [['Code', 'Price']]
  for (let i = 1; i <= 8; i++) rows.push([`P-${100 + i}`, 150])
  rows.push(['P-901', 10], ['P-902', 12], ['P-903', 'abc'])
  const file = buildSheet(rows)
  const draft = await existingDraft(client, siraj, purchasing.id, table.id, 'prices.xlsx', file, {
    mode: 'update_and_add',
  })
  const imp = await finished(await start(client, siraj, draft))
  return { siraj, purchasing, table, imp, file }
}

test.group('See past imports', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("A table's import history", async ({ client, assert }) => {
    const { siraj, table, imp } = await productsImport(client)
    const [line] = await historyOf(client, siraj, table.id)
    assert.equal(line.id, imp.id)
    assert.equal(line.fileName, 'prices.xlsx')
    assert.equal(line.createdBy, 'Siraj')
    assert.equal(line.createdAt, imp.createdAt.toISO())
    assert.equal(line.counts, '2 added · 8 updated · 1 sent to Rows to fix')
    assert.equal(line.status, 'Done')
  })

  test('Download the original file', async ({ client, assert }) => {
    const { siraj, table, imp, file } = await productsImport(client)
    const asha = await makeUser('Asha')
    await grantTable(asha, table.id, 'editor')
    const [line] = await historyOf(client, asha, table.id)
    assert.isTrue(line.can.download)
    const response = await client.get(`/imports/${imp.id}/file`).loginAs(asha)
    response.assertStatus(200)
    assert.include(response.header('content-disposition'), 'prices.xlsx')
    assert.isTrue(Buffer.from(response.body()).equals(file))
    assert.exists(siraj)
  })

  test("A viewer can't download the file", async ({ client, assert }) => {
    const { table, imp } = await productsImport(client)
    const sam = await makeUser('Sam')
    await grantTable(sam, table.id, 'viewer')
    const [line] = await historyOf(client, sam, table.id)
    assert.equal(line.fileName, 'prices.xlsx')
    assert.isFalse(line.can.download)
    const response = await client.get(`/imports/${imp.id}/file`).accept('json').loginAs(sam)
    response.assertStatus(403)
  })

  test("The app's Imports page is for admins", async ({ client, assert }) => {
    const sam = await makeUser('Sam')
    const home = await client.get('/').withInertia().loginAs(sam)
    assert.isFalse(home.inertiaProps.me.isAdmin)
    const page = await client.get('/imports').accept('json').loginAs(sam)
    page.assertStatus(403)
    const admin = await makeUser('Siraj', { admin: true })
    const allowed = await client.get('/imports').withInertia().loginAs(admin)
    allowed.assertStatus(200)
  })

  test('An undone import in the history', async ({ client, assert }) => {
    const { siraj, table, imp } = await productsImport(client)
    await db
      .from('imports')
      .where('id', imp.id)
      .update({
        status: 'undone',
        undone_by: siraj.id,
        undone_at: new Date('2026-10-01T05:12:00Z'),
      })
    const [line] = await historyOf(client, siraj, table.id)
    assert.equal(line.status, 'Undone')
    assert.equal(undoneText(line.undone!, 'Asia/Kolkata'), 'Undone by Siraj, 1 Oct 10:42')
  })

  test("A removed table's imports", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj', { admin: true })
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const imp = await importSheet(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildSheet([['Name'], ['Acme']])
    )
    const removed = await client
      .post(`/tables/${imp.tableId}/remove`)
      .accept('json')
      .withCsrfToken()
      .loginAs(siraj)
    removed.assertStatus(200)
    const page = await client.get('/imports').withInertia().loginAs(siraj)
    const [line] = page.inertiaProps.imports as ImportLine[]
    assert.equal(line.tableName, 'Suppliers')
    assert.isTrue(line.tableRemoved)
  })

  test('A line from an earlier year', async ({ client, assert }) => {
    const { siraj, table, imp } = await productsImport(client)
    await db
      .from('imports')
      .where('id', imp.id)
      .update({
        status: 'undone',
        undone_by: siraj.id,
        undone_at: new Date('2025-10-01T05:12:00Z'),
      })
    const [line] = await historyOf(client, siraj, table.id)
    assert.equal(undoneText(line.undone!, 'Asia/Kolkata'), 'Undone by Siraj, 1 Oct 2025 10:42')
  })
})
