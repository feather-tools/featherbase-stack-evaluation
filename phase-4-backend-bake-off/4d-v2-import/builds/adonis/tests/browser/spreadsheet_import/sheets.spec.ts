/**
 * Choose a file (tasks.md 3.1): a workbook with several sheets.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { uploadFile } from '#tests/support/imports'
import { buildWorkbook } from '#tests/support/workbook_builder'
import { supplierList } from '#tests/support/suppliers'

function workbook() {
  return buildWorkbook([
    { name: 'Read me', rows: [['How to use this file'], ['Keep the codes as they are']] },
    { name: 'Suppliers', rows: supplierList() },
    {
      name: 'Archive',
      hidden: true,
      rows: [
        ['Old name', 'Old code'],
        ['Archived Traders', 'ARC-001'],
      ],
    },
  ])
}

test.group('Choose a file', (group) => {
  group.each.setup(resetState)

  async function open(visit: any, browserContext: any) {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', workbook())
    await page.getByRole('heading', { name: 'Which sheet?' }).waitFor()
    return page
  }

  test('Several sheets', async ({ visit, browserContext, assert }) => {
    const page = await open(visit, browserContext)
    assert.isTrue(await page.getByRole('radio', { name: /^Suppliers/ }).isChecked())
    const archive = page.getByRole('radio', { name: /^Archive/ })
    assert.include((await archive.getAttribute('aria-label')) ?? '', 'hidden')
    assert.include(
      await page.getByText('Supplier 1', { exact: true }).first().innerText(),
      'Supplier 1'
    )
  })

  test('I choose another sheet', async ({ visit, browserContext }) => {
    const page = await open(visit, browserContext)
    await page.getByRole('radio', { name: /^Archive/ }).click()
    await page.getByText('Archived Traders').waitFor()
  })
})
