/**
 * Not a spec scenario: a WCAG 2.2 AA scan (axe) of the screens built so far,
 * in light and dark, because contrast failures sank earlier builds.
 */
import { test } from '@japa/runner'
import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from 'playwright'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { supplierRows, uploadFile } from '#tests/support/imports'
import { buildSheet } from '#tests/support/workbook_builder'

async function violations(page: Page) {
  // Scan a settled page: nothing loading, no transition half-way (a button
  // fading from disabled to enabled would be measured mid-fade).
  await page.waitForSelector('[aria-busy="true"]', { state: 'detached' })
  // Runs in the page (the test's own TypeScript has no DOM types).
  await page.evaluate('Promise.all(document.getAnimations().map((a) => a.finished))')
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return result.violations.map(
    (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`
  )
}

test.group('Accessibility (WCAG 2.2 AA)', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`the import wizard and the new table, ${theme}`, async ({
      visit,
      browserContext,
      assert,
    }) => {
      const siraj = await makeUser('Siraj')
      const purchasing = await makeModule('Purchasing')
      await letCreateTables(siraj, purchasing)
      await browserContext.loginAs(siraj)
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const rows = [
        ['Name', 'Code', 'Rating'],
        ...supplierRows(5).map((s) => [s.name, s.code, s.rating]),
      ]

      const page = await visit(`/modules/${purchasing.id}/import`)
      const found: string[] = []
      const scan = async (where: string) => {
        const list = await violations(page)
        found.push(...list.map((v) => `${where}: ${v}`))
      }
      await scan('file step')
      await uploadFile(page, 'suppliers.xlsx', buildSheet(rows))
      await page.getByRole('heading', { name: 'Which row holds the column names?' }).waitFor()
      await scan('header step')
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('heading', { name: 'Where should the rows go?' }).waitFor()
      await scan('destination step')
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('group', { name: 'Name' }).waitFor()
      await scan('columns step')
      await page.getByRole('button', { name: 'Preview import' }).click()
      await page.getByText('5 will be added').waitFor()
      await scan('preview step')
      await page.getByRole('button', { name: 'Import 5 rows' }).click()
      await page.getByText('5 added').waitFor({ timeout: 20_000 })
      await scan('summary')
      await page.getByRole('link', { name: 'Open table' }).click()
      await page.getByText('5 records').waitFor()
      await scan('table')
      assert.deepEqual(found, [])
    })
  }
})
