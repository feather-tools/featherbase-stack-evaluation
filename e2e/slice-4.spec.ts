// Slice 4 "Try it": import a file with "n/a" ratings, a blank name and values that don't fit; open Rows
// to fix; fix one row by hand, "Round all", "Fill all with…", "Make Notes Long text"; export what's left.
// ("Add Pune as an option" needs an existing table's fixed options, so its browser check comes with slice 5;
// the API test covers it now.)
import { expect, test } from '@playwright/test'
import { suppliersToFix, xlsx } from '../test/files'
import { chooseFile, home } from './helpers'

test('Slice 4: rows to fix', async ({ page }) => {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'suppliers-to-fix.xlsx', xlsx(suppliersToFix()))
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('New table name').fill('Suppliers to fix')
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Next' }).click()
  // Rating and Quantity as Whole number; Supplier name required
  await page.getByLabel('Type of Rating').selectOption('whole_number')
  await expect(page.getByText("2 of 20 don't fit").first()).toBeVisible()
  await page.getByLabel('Type of Quantity').selectOption('whole_number')
  await page.getByLabel('Type of Notes').selectOption('text')
  const required = page.getByRole('checkbox', { name: 'Required' }).first()
  await required.click()
  await expect(required).toBeChecked()
  await expect(page.getByText('1 blank in a required column')).toBeVisible()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(page.getByText('14 will be added · 6 will go to Rows to fix')).toBeVisible()
  await page.getByRole('button', { name: 'Import 14 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('14 added · 6 sent to Rows to fix')
  await page.getByRole('link', { name: '6 sent to Rows to fix' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (6)' })).toBeVisible()

  // fix one row by hand
  const rating = page.getByLabel('Row 5 Rating')
  await expect(rating).toHaveAttribute('aria-invalid', 'true')
  await rating.fill('3')
  await rating.press('Enter')
  await expect(page.getByRole('tab', { name: 'Rows to fix (5)' })).toBeVisible()

  // Round all
  await page.getByRole('button', { name: 'Round all 2' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (3)' })).toBeVisible()
  // Fill all with…
  await page.getByLabel('Fill Supplier name with').fill('Unknown')
  await page.getByRole('button', { name: 'Fill all' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (2)' })).toBeVisible()
  // Make Notes Long text
  await page.getByRole('button', { name: 'Make Notes Long text' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (1)' })).toBeVisible()

  // export what's left: row 10's "n/a"
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export these rows' }).click()
  expect((await download).suggestedFilename()).toBe('Suppliers to fix - rows to fix.xlsx')

  // the table now has 19 rows
  await page.getByRole('tab', { name: /^Rows \(/ }).click()
  await expect(page.getByRole('tab', { name: 'Rows (19)' })).toBeVisible()
})
