// Signs each seeded person in through the real sign-in page, once, and saves their session.
import { expect, test as setup } from '@playwright/test'

for (const who of ['siraj', 'asha', 'sam'] as const) {
  setup(`sign in as ${who}`, async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel('Email').fill(`${who}@featherbase.test`)
    await page.getByLabel('Password').fill(process.env.E2E_PASSWORD!)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'Modules' })).toBeVisible()
    await page.context().storageState({ path: `e2e/.auth/${who}.json` })
  })
}
