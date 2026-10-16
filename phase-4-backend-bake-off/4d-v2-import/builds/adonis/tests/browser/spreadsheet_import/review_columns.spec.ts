/**
 * Review the columns of a new table (tasks.md 3.4): the values that don't fit.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { uploadFile } from '#tests/support/imports'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'

test.group('Review the columns of a new table', (group) => {
  group.each.setup(resetState)

  test("See which values don't fit", async ({ visit, browserContext }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const rows: ExcelCell[][] = [['Supplier name', 'Rating']]
    for (let row = 2; row <= 41; row++)
      rows.push([`Supplier ${row}`, row === 17 || row === 31 ? 'n/a' : 4])
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', buildSheet(rows))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page
      .getByRole('group', { name: 'Rating' })
      .getByRole('button', { name: "2 of 40 don't fit" })
      .click()
    await page.getByText('Row 17: n/a').waitFor()
    await page.getByText('Row 31: n/a').waitFor()
  })
})
