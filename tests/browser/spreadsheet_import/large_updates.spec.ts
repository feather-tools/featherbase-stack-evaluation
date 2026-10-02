/**
 * Import the rows: a large update needs typing (tasks.md 5.4), in the browser.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { productsAndPrices } from '#tests/support/products'

test.group('Import the rows: large updates in the browser', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('A large update needs typing', async ({ visit, browserContext, assert }) => {
    const { siraj, purchasing, file } = await productsAndPrices(1200)
    await browserContext.loginAs(siraj)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'prices.xlsx', file)
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByText('Into Products').waitFor()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('radio', { name: 'Update matching rows', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByText('1,200 will be updated').waitFor()
    await page.getByRole('button', { name: 'Import 1,200 rows' }).click()

    const dialog = page.getByRole('dialog')
    const startButton = dialog.getByRole('button', { name: 'Start import' })
    assert.isTrue(await startButton.isDisabled())
    await dialog.getByLabel('Number of rows to update').fill('1100')
    assert.isTrue(await startButton.isDisabled())
    await dialog.getByLabel('Number of rows to update').fill('1200')
    await startButton.click()
    await page.getByText('1,200 updated').waitFor({ timeout: 60_000 })
  })
})
