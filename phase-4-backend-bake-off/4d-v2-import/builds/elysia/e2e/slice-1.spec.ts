// Slice 1 "Try it": upload a clean 40-row suppliers.xlsx with Name, Code, Rating, Active and Since;
// see the suggested types and samples; preview ("40 will be added"); import; open the table.
import { writeFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { suppliers, xlsx } from '../test/files'
import { chooseFile, home } from './helpers'

test('Slice 1: a clean workbook becomes a table', async ({ page }) => {
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  await chooseFile(page, 'suppliers.xlsx', xlsx(suppliers(40)))

  // A workbook with one sheet: straight to the header row
  await expect(page.getByRole('heading', { name: 'Which row holds the column names?' })).toBeVisible()
  await expect(page.getByText('Row 1 is the first row with at least two filled cells.')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()

  // Into a new table named from the file, in the module I started from
  await expect(page.getByLabel('New table name')).toHaveValue('Suppliers')
  await expect(page.getByLabel('Module')).toHaveValue(/\d+/)
  await page.getByRole('button', { name: 'Next' }).click()

  // Suggested types, samples and counts
  for (const [col, type] of [['Name', 'Text'], ['Code', 'Text'], ['Rating', 'Whole number'], ['Active', 'Yes/No'], ['Since', 'Date']]) {
    await expect(page.getByLabel(`Type of ${col}`)).toHaveValue(new RegExp(`^${{ Text: 'text', 'Whole number': 'whole_number', 'Yes/No': 'yes_no', Date: 'date' }[type]}$`))
  }
  await expect(page.getByText('all 40 fit')).toHaveCount(5)
  await expect(page.getByText('Acme Traders 1 · Bharat Metals 2 · Kovai Tools 3')).toBeVisible()
  await expect(page.getByText('02/02/2019 · 03/03/2020 · 04/04/2021')).toBeVisible()
  await page.getByRole('button', { name: 'Preview import' }).click()

  // Preview, then import
  await expect(page.getByText('40 will be added')).toBeVisible()
  await page.getByRole('button', { name: 'Import 40 rows' }).click()
  await expect(page.getByRole('status')).toHaveText('40 added')
  await page.getByRole('link', { name: 'Open table' }).click()

  // The new table opens with every row
  await expect(page.getByRole('heading', { name: 'Suppliers' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Rows (40)' })).toBeVisible()
  const first = page.getByRole('row').nth(1)
  await expect(first).toContainText('Acme Traders 1')
  await expect(first).toContainText('SUP-001')
  await expect(first).toContainText('02/02/2019')
  await expect(page.getByRole('row')).toHaveCount(41)

  // a deep link survives a reload
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Rows (40)' })).toBeVisible()
})

// "A file over 50 MB": the browser says so before uploading, so a file over the server's own body
// limit can't end in "Failed to fetch" (F35)
test('A file over 50 MB is refused before it is uploaded', async ({ page }) => {
  let uploads = 0
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/imports/files')) uploads++ })
  await home(page)
  await page.getByRole('link', { name: 'Import from a file' }).first().click()
  // Playwright passes files over 50 MB by path, so it is written to this test's output folder
  const path = test.info().outputPath('huge.csv')
  writeFileSync(path, new Uint8Array(60 * 1024 * 1024))
  await page.getByLabel('File to import').setInputFiles(path)
  await expect(page.getByRole('alert')).toHaveText('This file is larger than 50 MB.')
  expect(uploads).toBe(0)
})
