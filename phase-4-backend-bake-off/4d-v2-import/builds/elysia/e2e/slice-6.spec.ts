// Slice 6 "Try it": undo an import that created a table and restore it from the trash; remove a table and
// find its imports on the app's Imports page.
import { expect, test } from '@playwright/test'
import { suppliers, xlsx } from '../test/files'
import { chooseFile, home } from './helpers'

async function importNewTable(page: import('@playwright/test').Page, name: string) {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'suppliers.xlsx', xlsx(suppliers(12)))
  await page.getByRole('button', { name: 'Next' }).click()
  const fresh = page.getByRole('radio', { name: 'A new table' })
  if (!(await fresh.isChecked())) await fresh.click()
  await page.getByLabel('New table name').fill(name)
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Preview import' }).click()
  await page.getByRole('button', { name: 'Import 12 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('12 added')
  await page.getByRole('link', { name: 'Open table' }).click()
}

test('Slice 6: history and undo', async ({ page }) => {
  await importNewTable(page, 'Undo me')
  await page.getByRole('tab', { name: 'Imports' }).click()
  await expect(page.getByRole('cell', { name: 'suppliers.xlsx' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download file' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('This removes Undo me and its 12 rows.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo the import' }).click()
  await expect(page.getByText('Import undone.')).toBeVisible()

  // restore it from the trash
  await page.getByRole('link', { name: 'Trash' }).click()
  await page.getByRole('listitem').filter({ hasText: 'Undo me' }).getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Table restored.')).toBeVisible()
  await home(page)
  await expect(page.getByRole('link', { name: 'Undo me' })).toBeVisible()

  // remove a table and find its imports on the app's Imports page
  await importNewTable(page, 'Remove me')
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Remove table' }).click()
  await expect(page.getByText('Remove me is in the trash.')).toBeVisible()
  await page.getByRole('link', { name: 'Imports', exact: true }).click()
  const line = page.getByRole('row').filter({ hasText: 'Remove me' })
  await expect(line).toContainText('table removed')
  await expect(line).toContainText('12 added')
  // the undone import's line says so
  await expect(page.getByRole('row').filter({ hasText: 'Undo me' })).toContainText(/Undone by Siraj, \d{1,2} [A-Z][a-z]{2} \d{2}:\d{2}/)
})
