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
  // one edit is one save: Enter, then the field losing focus while the save is under way, must not
  // send it twice (that gave a false "Someone else changed this row")
  let patches = 0 // one edit must send one save (F37): this count fails if the guard goes
  await page.route('**/rows-to-fix/*', async (route) => {
    if (route.request().method() === 'PATCH') { patches++; await new Promise((r) => setTimeout(r, 300)) }
    await route.continue()
  })
  // an edit that still doesn't fit stays, with its new problem and no conflict
  const other = page.getByLabel('Row 10 Rating')
  await other.fill('three')
  await other.press('Enter')
  // a focused window fires blur as the field is disabled for the save; a headless page doesn't, so send it
  await other.evaluate((el) => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await expect(page.getByText("Rating: “three” isn't a whole number")).toBeVisible()
  // See the original value: hovering the cell shows the file's "n/a"
  await expect(other).toHaveAttribute('title', /In the file: n\/a/)
  await page.waitForTimeout(300)
  expect(patches).toBe(1)
  await expect(page.getByText(/changed this row while you were editing/)).toHaveCount(0)
  await other.fill('4')
  await other.press('Enter')
  await other.evaluate((el) => el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  await expect(page.getByRole('tab', { name: 'Rows to fix (4)' })).toBeVisible()
  await page.waitForTimeout(300)
  expect(patches).toBe(2)
  await expect(page.getByText(/changed this row while you were editing/)).toHaveCount(0)
  await page.unroute('**/rows-to-fix/*')

  // Round all
  await page.getByRole('button', { name: 'Round all 2' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (2)' })).toBeVisible()
  // Fill all with…
  await page.getByLabel('Fill Supplier name with').fill('Unknown')
  await page.getByRole('button', { name: 'Fill all' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (1)' })).toBeVisible()

  // export what's left: row 13's long note
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Export these rows' }).click()
  expect((await download).suggestedFilename()).toBe('Suppliers to fix - rows to fix.xlsx')

  // Make Notes Long text
  await page.getByRole('button', { name: 'Make Notes Long text' }).click()
  await expect(page.getByRole('tab', { name: 'Rows to fix (0)' })).toBeVisible()

  // the table now has all 20 rows
  await page.getByRole('tab', { name: /^Rows \(/ }).click()
  await expect(page.getByRole('tab', { name: 'Rows (20)' })).toBeVisible()
})

// V10, "Fixing while an import runs": when an import holds the table longer than the save waits, the
// server answers 423 (the API test makes a real import hold it); here that answer is given to the page,
// which must keep my edit so I can save it again in a moment (F33).
test('Fixing while an import runs: my edit is kept after the 423', async ({ page }) => {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'suppliers-busy.xlsx', xlsx(suppliersToFix()))
  await page.getByRole('button', { name: 'Next' }).click()
  // the first test's table matches this file, so it's offered first; choose a new table
  const fresh = page.getByRole('radio', { name: 'A new table' })
  if (!(await fresh.isChecked())) await fresh.click()
  await page.getByLabel('New table name').fill('Suppliers busy')
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('Type of Rating').selectOption('whole_number')
  await expect(page.getByText("2 of 20 don't fit").first()).toBeVisible()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await page.getByRole('button', { name: /^Import \d+ rows$/ }).click()
  await page.getByRole('link', { name: /sent to Rows to fix$/ }).click()
  const tab = page.getByRole('tab', { name: /^Rows to fix \(\d+\)$/ })
  const before = await tab.textContent()

  let busy = true
  await page.route('**/rows-to-fix/*', async (route) => {
    if (route.request().method() === 'PATCH' && busy)
      return route.fulfill({ status: 423, contentType: 'application/json', body: JSON.stringify({ message: 'An import into Suppliers busy is running; try again in a moment.' }) })
    return route.continue()
  })
  const rating = page.getByLabel('Row 5 Rating')
  await rating.fill('3')
  await rating.press('Enter')
  await expect(page.getByText('An import into Suppliers busy is running; try again in a moment.')).toBeVisible()
  await page.waitForTimeout(500) // after the page refreshes its rows, the edit is still there
  await expect(rating).toHaveValue('3')
  await expect(tab).toHaveText(before!) // nothing was saved

  busy = false // the import lets go: saving again works
  await rating.press('Enter')
  await expect(tab).not.toHaveText(before!)
})
