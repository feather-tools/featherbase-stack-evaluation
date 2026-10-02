import { expect, type Page } from '@playwright/test'

export async function signIn(page: Page, who: 'siraj' | 'asha' | 'sam') {
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(`${who}@featherbase.test`)
  await page.getByLabel('Password').fill(process.env.E2E_PASSWORD!)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Modules' })).toBeVisible()
}

/** Choose a file in the wizard's file step, as a person picking it would. */
export async function chooseFile(page: Page, name: string, bytes: Uint8Array) {
  await page.getByLabel('File to import').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })
}
