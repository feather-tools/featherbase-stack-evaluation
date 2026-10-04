/**
 * Slice 7's "Try it" in a real browser (headless Chromium): Sam, who can
 * only view Products, doesn't see it among the destinations; a 50,000-row
 * import shows its count while it runs; a failure forced mid-import shows
 * Interrupted, then Run again finishes it. Not a scenario of its own.
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { resetState } from '#tests/support/state'
import { grantTable, letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import { ImportCheckpoints } from '#imports/checkpoints'

test.group('Try it: people, rules and size', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return async () => {
      await stopWorker()
      app.container.restore(ImportCheckpoints)
    }
  })

  test('a viewer, a 50,000-row import, an interrupted import run again', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const sam = await makeUser('Sam')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const { table } = await makeTable(purchasing, 'Products', siraj, [
      { name: 'Code', key: true },
      'Name',
    ])
    await grantTable(sam, table.id, 'viewer')

    // Sam can only view Products: it isn't offered.
    await browserContext.loginAs(sam)
    const samPage = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(
      samPage,
      'products.xlsx',
      buildSheet([
        ['Code', 'Name'],
        ['P-1', 'Bolt'],
      ])
    )
    await samPage.getByRole('button', { name: 'Next' }).click()
    await samPage.getByRole('heading', { name: 'Where should the rows go?' }).waitFor()
    assert.isFalse(await samPage.getByText('Best matches').isVisible())
    assert.isFalse(await samPage.getByRole('button', { name: /Products/ }).isVisible())
    await samPage.close()
    await browserContext.clearCookies()

    // 50,000 rows: the count while it runs, held at the 25th batch to look at it.
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    let failAt: number | null = null
    app.container.swap(ImportCheckpoints, () => ({
      async afterBatch(_id: number, processed: number) {
        if (processed === 25_000 && failAt === null) await held
        if (failAt !== null && processed === failAt) throw new Error('forced by the test')
      },
    }))
    const rows: ExcelCell[][] = [['Item', 'Quantity']]
    for (let i = 1; i <= 50_000; i++) rows.push([`Item ${i}`, i % 50])
    await browserContext.loginAs(siraj)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'items.xlsx', buildSheet(rows))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByRole('button', { name: 'Import 50,000 rows' }).click()
    await page.getByText('25,000 of 50,000 imported').waitFor({ timeout: 60_000 })
    release()
    await page.getByText('50,000 added').waitFor({ timeout: 60_000 })

    // A failure forced at row 5,000: Interrupted, then Run again.
    failAt = 5000
    const again = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(again, 'items-2.xlsx', buildSheet(rows.slice(0, 10_001)))
    await again.getByRole('button', { name: 'Next' }).click()
    await again.getByRole('button', { name: 'Next' }).click()
    await again.getByRole('button', { name: 'Preview import' }).click()
    await again.getByRole('button', { name: 'Import 10,000 rows' }).click()
    await again.getByRole('heading', { name: /Interrupted/ }).waitFor({ timeout: 60_000 })
    await again.getByText('The import failed. Nothing was saved.').waitFor()
    failAt = -1
    await again.getByRole('button', { name: 'Run again' }).click()
    await again.getByText('10,000 added').waitFor({ timeout: 60_000 })
    assert.isFalse(await again.getByRole('button', { name: 'Run again' }).isVisible())
  }).timeout(180_000)
})
