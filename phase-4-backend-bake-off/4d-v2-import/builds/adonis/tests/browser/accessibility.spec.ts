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
import { importSheet } from '#tests/support/api_import'
import { productsAndPrices } from '#tests/support/products'
import { grantTable } from '#tests/support/people'
import { markInterrupted } from '#imports/status'
import db from '@adonisjs/lucid/services/db'

async function violations(page: Page) {
  // Scan a settled page: nothing loading, no transition half-way (a button
  // fading from disabled to enabled would be measured mid-fade).
  await page.waitForSelector('[aria-busy="true"]', { state: 'detached' })
  // Runs in the page (the test's own TypeScript has no DOM types).
  await page.evaluate('Promise.allSettled(document.getAnimations().map((a) => a.finished))')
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

  for (const theme of ['light', 'dark'] as const) {
    test(`Rows to fix, ${theme}`, async ({ client, visit, browserContext, assert }) => {
      const siraj = await makeUser('Siraj')
      const purchasing = await makeModule('Purchasing')
      await letCreateTables(siraj, purchasing)
      const rows = [['Name', 'Rating', 'Quantity']]
      for (let row = 2; row <= 11; row++) {
        rows.push([row === 4 ? null : `S${row}`, row === 5 ? 'n/a' : 4, row === 6 ? 2.5 : 1] as any)
      }
      const imp = await importSheet(
        client,
        siraj,
        purchasing.id,
        'suppliers.xlsx',
        buildSheet(rows as any),
        {
          '1': { required: true },
          '2': { type: 'whole_number' },
          '3': { type: 'whole_number' },
        }
      )
      await browserContext.loginAs(siraj)
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
      await page.getByRole('row', { name: /^Row 5/ }).waitFor()
      const found: string[] = []
      const scan = async (where: string) => {
        const list = await violations(page)
        found.push(...list.map((v) => `${where}: ${v}`))
      }
      await scan('rows to fix')
      await page
        .getByRole('row', { name: /^Row 5/ })
        .getByRole('button', { name: 'Edit Rating' })
        .click()
      await scan('editing a cell')
      await page.keyboard.press('Escape')
      await page
        .getByRole('row', { name: /^Row 5/ })
        .getByRole('button', { name: 'Discard' })
        .click()
      await page.getByRole('dialog').waitFor()
      await scan('discard dialog')
      assert.deepEqual(found, [])
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`into an existing table, ${theme}`, async ({ visit, browserContext, assert }) => {
      const { siraj, purchasing, file } = await productsAndPrices(1200)
      await browserContext.loginAs(siraj)
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const page = await visit(`/modules/${purchasing.id}/import`)
      const found: string[] = []
      const scan = async (where: string) => {
        const list = await violations(page)
        found.push(...list.map((v) => `${where}: ${v}`))
      }
      await uploadFile(page, 'prices.xlsx', buildSheet([['Code', 'Price', 'Notes']]))
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByText('Into Products').waitFor()
      await scan('destination step, an existing table')
      await page.getByRole('button', { name: 'Back' }).click()
      await page.getByRole('button', { name: 'Back' }).click()
      await uploadFile(page, 'prices.xlsx', file)
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('radio', { name: 'Update matching rows', exact: true }).waitFor()
      await scan('map step')
      await page.getByRole('button', { name: 'Preview import' }).click()
      await page.getByText('1,200 will be updated').waitFor()
      await scan('preview, updates')
      await page.getByRole('button', { name: 'Import 1,200 rows' }).click()
      await page.getByRole('dialog').waitFor()
      await scan('typing the number of updates')
      assert.deepEqual(found, [])
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`history, undo and the trash, ${theme}`, async ({
      client,
      visit,
      browserContext,
      assert,
    }) => {
      const siraj = await makeUser('Siraj', { admin: true })
      const purchasing = await makeModule('Purchasing')
      await letCreateTables(siraj, purchasing)
      const rows = [['Name'], ['Acme'], ['Kovai']]
      const imp = await importSheet(
        client,
        siraj,
        purchasing.id,
        'suppliers.xlsx',
        buildSheet(rows)
      )
      await browserContext.loginAs(siraj)
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const page = await visit(`/tables/${imp.tableId}?tab=imports`)
      const found: string[] = []
      const scan = async (where: string) => {
        const list = await violations(page)
        found.push(...list.map((v) => `${where}: ${v}`))
      }
      await page.getByRole('button', { name: 'Undo' }).waitFor()
      await scan('imports tab')
      await page.getByRole('button', { name: 'Undo' }).click()
      await page.getByRole('dialog').getByText('This removes Suppliers and its 2 rows.').waitFor()
      await scan('undo dialog')
      await page.getByRole('button', { name: 'Undo import' }).click()
      await page.getByRole('heading', { name: 'Trash' }).waitFor()
      await scan('trash')
      await page.getByRole('link', { name: 'Imports' }).click()
      await page.getByRole('heading', { name: 'Imports' }).waitFor()
      await scan("the app's imports page")
      assert.deepEqual(found, [])
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`an interrupted import, assigning and comments, ${theme}`, async ({
      client,
      visit,
      browserContext,
      assert,
    }) => {
      const siraj = await makeUser('Siraj')
      const asha = await makeUser('Asha')
      const purchasing = await makeModule('Purchasing')
      await letCreateTables(siraj, purchasing)
      const rows = [
        ['Name', 'Rating'],
        ['Acme', 'n/a'],
        ['Kovai', 4],
        ['Zen', 'n/a'],
      ]
      const imp = await importSheet(
        client,
        siraj,
        purchasing.id,
        'suppliers.xlsx',
        buildSheet(rows as any),
        {
          '2': { type: 'whole_number' },
        }
      )
      await grantTable(asha, imp.tableId!, 'editor')
      await browserContext.loginAs(siraj)
      await browserContext.addCookies([
        { name: 'app_theme', value: theme, domain: 'localhost', path: '/' },
      ])
      const found: string[] = []
      let page = await visit(`/tables/${imp.tableId}?tab=rows-to-fix`)
      const scan = async (where: string) => {
        const list = await violations(page)
        found.push(...list.map((v) => `${where}: ${v}`))
      }
      await page.getByLabel('Select row 2').check()
      await page.getByLabel('Assign 1 selected row to').waitFor()
      await scan('assigning')
      await page
        .getByRole('row', { name: /^Row 2/ })
        .getByRole('button', { name: 'Comments (0)' })
        .click()
      await page.getByLabel('Your comment').waitFor()
      await scan('comments dialog')

      // An interrupted import, with Run again.
      const second = await importSheet(
        client,
        siraj,
        purchasing.id,
        'more.xlsx',
        buildSheet([['Code'], ['A']])
      )
      await db.from('imports').where('id', second.id).update({ status: 'importing' })
      await markInterrupted(second.id, 'The import failed. Nothing was saved.')
      page = await visit(`/imports/${second.id}`)
      await page.getByRole('button', { name: 'Run again' }).waitFor()
      await scan('interrupted import')
      assert.deepEqual(found, [])
    })
  }
})
