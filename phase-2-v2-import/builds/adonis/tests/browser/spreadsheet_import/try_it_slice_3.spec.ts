/**
 * Slice 3's "Try it" in a real browser (headless Chromium): a workbook with
 * a title row and a hidden sheet; pick the header; rename the table; make
 * Code the key and see "1 repeated key". Not a scenario of its own.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { uploadFile } from '#tests/support/imports'
import { buildWorkbook, type ExcelCell } from '#tests/support/workbook_builder'

function messy() {
  const rows: ExcelCell[][] = [['Supplier list 2026'], [], ['Supplier name', 'Code', 'City']]
  for (let row = 4; row <= 23; row++) {
    rows.push([`Supplier ${row}`, row === 8 || row === 20 ? 'SUP-007' : `V-${row}`, 'Chennai'])
  }
  return buildWorkbook([
    { name: 'Read me', rows: [['How to use this file'], ['Keep the codes as they are']] },
    { name: 'Suppliers', rows },
    {
      name: 'Archive',
      hidden: true,
      rows: [
        ['Old name', 'Old code'],
        ['Archived', 'A-1'],
      ],
    },
  ])
}

test.group('Try it: messy files and the review', (group) => {
  group.each.setup(resetState)

  test('a title row, a hidden sheet, a renamed table and a repeated key', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await makeTable(purchasing, 'Vendors', siraj, ['Name'])
    await browserContext.loginAs(siraj)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'messy.xlsx', messy())

    await page.getByRole('heading', { name: 'Which sheet?' }).waitFor()
    assert.isTrue(await page.getByRole('radio', { name: /^Suppliers/ }).isChecked())
    assert.include(
      (await page.getByRole('radio', { name: /^Archive/ }).getAttribute('aria-label')) ?? '',
      'hidden'
    )
    await page.getByRole('row', { name: 'Row 3 · header' }).waitFor()
    await page.getByText('Rows 1–2 above the header are not imported.').waitFor()

    await page.getByRole('row', { name: 'Row 4' }).click()
    await page.getByRole('row', { name: 'Row 4 · header' }).waitFor()
    await page.getByRole('row', { name: 'Row 3 · not imported' }).click()
    await page.getByRole('row', { name: 'Row 3 · header' }).waitFor()

    await page.getByRole('button', { name: 'Next' }).click()
    const name = page.getByLabel('Table name')
    await name.fill('Vendors')
    await page.getByText('Purchasing already has a table called Vendors.').waitFor()
    await page.getByRole('button', { name: 'Import into Vendors' }).waitFor()
    await name.fill('Suppliers 2026 list')
    await page
      .getByText('Purchasing already has a table called Vendors.')
      .waitFor({ state: 'detached' })

    await page.getByRole('button', { name: 'Next' }).click()
    const code = page.getByRole('group', { name: 'Code' })
    await code.getByLabel('Key').check()
    await code.getByText('1 repeated key').waitFor()
    await code.getByLabel('Key').uncheck()
    await code.getByText('1 repeated key').waitFor({ state: 'detached' })
    await code.getByLabel('Type').selectOption('Link to Vendors')
    await code.getByText("20 of 20 don't fit").waitFor()
  })
})
