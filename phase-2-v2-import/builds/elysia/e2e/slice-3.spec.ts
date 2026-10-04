// Slice 3 "Try it": upload a workbook with a title row and a hidden sheet; pick the header; rename the
// table; make Code the key and see "1 repeated key".
import { expect, test } from '@playwright/test'
import { messySuppliers, workbook } from '../test/files'
import { chooseFile, home } from './helpers'

test('Slice 3: messy files and the review', async ({ page }) => {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'messy-suppliers.xlsx', workbook(messySuppliers()))

  // Several sheets: Suppliers is chosen, Archive is listed as hidden
  await expect(page.getByRole('heading', { name: 'Which sheet?' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Suppliers/ })).toBeChecked()
  await expect(page.getByText('hidden')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()

  // A title above the header: row 3 is chosen; I pick row 4, then back to row 3
  await expect(page.getByText('Row 3 is the first row with at least two filled cells.')).toBeVisible()
  await page.getByRole('row', { name: /^4 Supplier 1/ }).click()
  await expect(page.getByText('Rows 1–3 above the header are not imported.')).toBeVisible()
  await page.getByRole('row', { name: /^3 Supplier name/ }).click()
  await expect(page.getByText('Rows 1–2 above the header are not imported.')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()

  // the seeded Products shares two of the three columns, so it's offered first; choose a new table
  await page.getByRole('radio', { name: 'A new table' }).click()
  await expect(page.getByLabel('New table name')).toBeVisible()
  // rename the table
  await page.getByLabel('New table name').fill('Vendors')
  await expect(page.getByLabel('New table name')).toHaveValue('Vendors')
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Columns of the new table "Vendors"' })).toBeVisible()

  // make Code the key: "1 repeated key"
  const codeKey = page.getByRole('checkbox', { name: 'Key' }).nth(1)
  await codeKey.click() // the plan answers, then the box shows checked
  await expect(codeKey).toBeChecked()
  await expect(page.getByText('1 repeated key')).toBeVisible()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(page.getByText('29 will be added · 1 will go to Rows to fix')).toBeVisible()
  await expect(page.getByText('Code: is also in row 8 (1)')).toBeVisible()
})
