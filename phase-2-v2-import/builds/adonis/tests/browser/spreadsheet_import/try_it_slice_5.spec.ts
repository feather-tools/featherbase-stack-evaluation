/**
 * Slice 5's "Try it" in a real browser (headless Chromium): import a price
 * list into Products; see "Update matching rows" on Code; check that only
 * prices changed and the blank Discount kept its value. Products is made
 * the way a person would: by importing products.xlsx with Code as the key.
 * Not a scenario of its own.
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { buildSheet } from '#tests/support/workbook_builder'
import { productFiles } from '../../../commands/try_it_files.js'

test.group('Try it: into an existing table', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('a price list updates only the prices of Products', async ({
    visit,
    browserContext,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const [products, prices] = productFiles()

    // Products, with Code as its key.
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'products.xlsx', buildSheet(products))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('group', { name: 'Code' }).getByLabel('Key').check()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByRole('button', { name: 'Import 10 rows' }).click()
    await page.getByText('10 added').waitFor({ timeout: 20_000 })

    // The price list goes into Products, updating on Code.
    const again = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(again, 'price-list.xlsx', buildSheet(prices))
    await again.getByRole('button', { name: 'Next' }).click()
    await again.getByText('Into Products').waitFor()
    await again.getByRole('button', { name: 'Next' }).click()
    assert.isTrue(
      await again.getByRole('radio', { name: 'Update matching rows', exact: true }).isChecked()
    )
    assert.equal(await again.getByLabel('Match rows on').inputValue(), await codeColumnId())
    assert.equal(await again.getByLabel('Goes into').nth(1).inputValue(), 'Price')
    await again.getByRole('button', { name: 'Preview import' }).click()
    await again.getByText('7 will be updated · 3 unchanged').waitFor()
    await again.getByText("7 rows will be updated. Undo can't restore their old values.").waitFor()
    // The button counts the rows added or updated ("Several counts").
    await again.getByRole('button', { name: 'Import 7 rows' }).click()
    await again.getByText('7 updated · 3 unchanged').waitFor({ timeout: 20_000 })

    const table = await db.from('data_tables').where('name', 'Products').first()
    const columns = await db.from('data_columns').where('table_id', table.id).orderBy('position')
    const value = (row: any, name: string) => row[`c_${columns.find((c) => c.name === name).id}`]
    const records = await db.from(`data.t_${table.id}`).orderBy('id')
    assert.deepEqual(
      records.map((r) => [
        value(r, 'Code'),
        value(r, 'Name'),
        value(r, 'Price'),
        value(r, 'Discount'),
      ]),
      Array.from({ length: 10 }, (_, i) => [
        `P-${101 + i}`,
        `Product ${i + 1}`,
        `${i < 3 ? 101 + i : 201 + i}.00`,
        '5',
      ])
    )
  })
})

async function codeColumnId() {
  const code = await db.from('data_columns').where('name', 'Code').first()
  return String(code.id)
}
