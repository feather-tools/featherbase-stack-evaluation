// Slice 7 "Try it": sign in as Sam with view-only access and see Products missing from the destinations;
// import 50,000 rows and watch the count; force a failure mid-import and see "Interrupted", then "Run again".
// (The e2e server fails the first import that reaches row 5,000, once.)
import { expect, test } from '@playwright/test'
import { priceList, xlsx } from '../test/files'
import { chooseFile, home } from './helpers'

const rows = (n: number) => [['Code', 'Name', 'Qty'], ...Array.from({ length: n }, (_, i) => [`K-${i + 1}`, `Item ${i + 1}`, i % 50])]

async function importRows(page: import('@playwright/test').Page, n: number, name: string) {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, `${name}.xlsx`, xlsx(rows(n)))
  await page.getByRole('button', { name: 'Next' }).click()
  // Code and Name match Products, so it's offered first; choose a new table
  const fresh = page.getByRole('radio', { name: 'A new table' })
  if (!(await fresh.isChecked())) await fresh.click()
  await page.getByLabel('New table name').fill(name)
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await page.getByRole('button', { name: `Import ${n.toLocaleString('en-US')} rows` }).click()
}

test.describe('as Sam, who can only view Products', () => {
  test.use({ storageState: 'e2e/.auth/sam.json' })
  test('Slice 7: Products is not offered to a viewer', async ({ page }) => {
    await home(page)
    await expect(page.getByRole('link', { name: 'Products' })).toBeVisible() // he can view it
    await page.getByRole('link', { name: 'Import from a file' }).first().click()
    await chooseFile(page, 'price-list.xlsx', xlsx(priceList()))
    await expect(page.getByRole('alert')).toHaveText("You can't create tables in any module, and no table you can import into matches this file.")
  })
})

test('Slice 7: a failure mid-import, Run again, and 50,000 rows', async ({ page }) => {
  test.setTimeout(180_000)
  await importRows(page, 10_000, 'Forced failure')
  await expect(page.getByRole('alert')).toHaveText('The import stopped before it finished. Nothing was saved.', { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /^Interrupted/ })).toBeVisible()
  await page.getByRole('button', { name: 'Run again' }).click()
  await expect(page.getByRole('status')).toHaveText('10,000 added', { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Run again' })).toHaveCount(0)

  await importRows(page, 50_000, 'Fifty thousand')
  await expect(page.getByRole('status')).toHaveText(/^[\d,]+ of 50,000 imported$/, { timeout: 60_000 })
  await expect(page.getByRole('status')).toHaveText('50,000 added', { timeout: 120_000 })
  await page.getByRole('link', { name: 'Open table' }).click()
  await expect(page.getByRole('tab', { name: 'Rows (50,000)' })).toBeVisible()
})
