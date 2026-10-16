/**
 * Rows to fix (tasks.md 4.3): Rows wait until they are fixed, on screen.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { importSheet } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

/** Suppliers with "n/a" in Rating on the given spreadsheet rows. */
function suppliers(bad: number[], total = 40) {
  const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
  for (let row = 2; row <= total + 1; row++)
    rows.push([`Supplier ${row}`, bad.includes(row) ? 'n/a' : 4])
  return buildSheet(rows)
}

test.group('Rows to fix: Rows wait until they are fixed', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  async function open(client: any, browserContext: any, visit: any, bad: number[]) {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const imp = await importSheet(client, siraj, purchasing.id, 'suppliers.xlsx', suppliers(bad), {
      '2': { type: 'whole_number' },
    })
    await browserContext.loginAs(siraj)
    const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
    return { page, imp }
  }

  test('A row waits with its problems', async ({ client, browserContext, visit, assert }) => {
    const { page } = await open(client, browserContext, visit, [17])
    const row = page.getByRole('row', { name: /^Row 17/ })
    await row.waitFor()
    const text = await row.innerText()
    assert.include(text, 'open')
    assert.include(text, 'to be added')
    assert.include(text, "Rating: “n/a” isn't a whole number")
    const rating = row.getByRole('cell', { name: /^Rating/ })
    assert.equal(await rating.getAttribute('aria-invalid'), 'true')
  })

  test('The count on the table', async ({ client, browserContext, visit }) => {
    const bad = Array.from({ length: 23 }, (_, i) => i + 2)
    const { page } = await open(client, browserContext, visit, bad)
    await page.getByRole('tab', { name: 'Rows to fix (23)' }).waitFor()
  })

  test('See the original value', async ({ client, browserContext, visit, assert }) => {
    const { page } = await open(client, browserContext, visit, [17])
    const row = page.getByRole('row', { name: /^Row 17/ })
    await row.getByRole('button', { name: 'Edit Rating' }).click()
    const editor = page.getByLabel('Rating on row 17')
    await editor.fill('three')
    await editor.press('Enter')
    await row.getByText("Rating: “three” isn't a whole number").waitFor()
    const cell = row.getByRole('cell', { name: /^Rating/ })
    assert.include(await cell.innerText(), 'three')
    await cell.getByText('three').hover()
    await page.getByRole('tooltip').getByText('In the file: n/a').waitFor()
  })
})
