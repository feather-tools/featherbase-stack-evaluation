import { expect, type Page } from '@playwright/test'

/** Open the app as the signed-in person of this project (see sign-in.setup.ts). */
export async function home(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Modules' })).toBeVisible()
}

/** Choose a file in the wizard's file step, as a person picking it would. */
export async function chooseFile(page: Page, name: string, bytes: Uint8Array) {
  await page.getByLabel('File to import').setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })
}
