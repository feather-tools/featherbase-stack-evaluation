// Slice 5 "Try it": import a price list into Products; see "Update matching rows" on Code; check that only
// prices changed and the blank Discount kept its value. Then new products with "Pune", which City lacks:
// "Add Pune as an option" (Q32).
import { expect, test } from '@playwright/test'
import { newProducts, priceList, xlsx } from '../test/files'
import { chooseFile, home } from './helpers'

test('Slice 5: into an existing table', async ({ page }) => {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'price-list.xlsx', xlsx(priceList()))
  await page.getByRole('button', { name: 'Next' }).click()
  // Products has all three columns: it's chosen
  await expect(page.getByRole('button', { name: /^Products in Purchasing/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByRole('heading', { name: 'Map the columns to "Products"' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Update matching rows on Code' })).toBeChecked()
  await expect(page.getByText('Chosen because Code is the key column.')).toBeVisible()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(page.getByText('10 will be updated')).toBeVisible()
  await expect(page.getByText("10 rows will be updated. Undo can't restore their old values.")).toBeVisible()
  await page.getByRole('button', { name: 'Import 10 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('10 updated')
  await page.getByRole('link', { name: 'Open table' }).click()
  const p104 = page.getByRole('row', { name: /P-104/ })
  await expect(p104).toContainText('Hinge') // other values kept
  await expect(p104).toContainText('230.00') // the new price
  await expect(p104).toContainText('15') // the blank Discount kept its value

  // new products, one in Pune
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'new-products.xlsx', xlsx(newProducts()))
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: 'Update matching rows and add the rest' }).click()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(page.getByText('1 will be added · 2 will go to Rows to fix')).toBeVisible()
  await page.getByRole('button', { name: 'Import 1 rows' }).click()
  await page.getByRole('link', { name: '2 sent to Rows to fix' }).click()
  await page.getByRole('button', { name: 'Add Pune as an option' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (0)' })).toBeVisible()
  await page.getByRole('tab', { name: /^Rows \(/ }).click()
  await expect(page.getByRole('tab', { name: 'Rows (13)' })).toBeVisible()
  await expect(page.getByRole('row', { name: /P-203/ })).toContainText('Pune') // "pune" stored as the option's spelling
})
