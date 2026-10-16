import { test, expect } from '@playwright/test'

test('projects table', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /projects/i })).toBeVisible()
})

test('display empty projects table', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('columnheader', { name: /name/i })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: /description/i })).toBeVisible()
})