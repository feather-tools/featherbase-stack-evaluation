// Slice 2 "Try it": import a sheet with 12.5% cells, ₹ amounts, text dates, "chennai", "acme.in" and
// "044-2345 6789"; check each stored value and each message on the review.
import { expect, test } from '@playwright/test'
import { everyType, xlsx } from '../test/files'
import { chooseFile, signIn } from './helpers'

test('Slice 2: every value type', async ({ page }) => {
  await signIn(page, 'siraj')
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'every-type.xlsx', xlsx(everyType()))
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('New table name').fill('Every type')
  await page.getByRole('button', { name: 'Next' }).click()

  const types = { Discount: 'percent', Amount: 'currency', Since: 'date', City: 'single_choice', Website: 'url', Phone: 'phone' }
  for (const [col, type] of Object.entries(types)) await expect(page.getByLabel(`Type of ${col}`)).toHaveValue(type)
  await expect(page.getByText('₹, as most cells show')).toBeVisible()
  await expect(page.getByText('Dates read as day/month')).toBeVisible()
  await expect(page.getByText('chennai and Chennai merged as Chennai')).toBeVisible()
  await expect(page.getByText('https:// added to 10 links')).toBeVisible()
  await expect(page.getByText('10 phone numbers tidied')).toBeVisible()
  await expect(page.getByText('Phones without a code read as India (+91)')).toBeVisible()

  // an override and its way back
  await page.getByRole('button', { name: 'Keep them apart' }).click()
  await expect(page.getByText('Spellings kept apart')).toBeVisible()
  await page.getByRole('button', { name: 'Merge them' }).click()
  await expect(page.getByText('chennai and Chennai merged as Chennai')).toBeVisible()

  await page.getByRole('button', { name: 'Preview import' }).click()
  await page.getByRole('button', { name: 'Import 20 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('20 added')
  await page.getByRole('link', { name: 'Open table' }).click()

  const first = page.getByRole('row').nth(1)
  for (const shown of ['Supplier 1', '8.0%', '₹1,012.50', '25/12/2020', 'Mumbai', 'https://acme.in', '+91 44 2345 6789']) await expect(first).toContainText(shown)
  await expect(page.getByRole('row').nth(3)).toContainText('Chennai') // "chennai" stored as the option's spelling
})
