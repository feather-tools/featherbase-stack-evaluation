/**
 * Slice 1: a clean workbook becomes a table (tasks.md 1.1–1.3, 1.6–1.8).
 * Each test is named after its scenario in specs/tables/spreadsheet-import.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { makeModule, makeUser, letCreateTables } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { supplierRows, uploadFile } from '#tests/support/imports'
import { buildSheet, excelDate, type ExcelCell } from '#tests/support/workbook_builder'

function suppliersWorkbook(options: { naRatings?: number[] } = {}) {
  const rows: ExcelCell[][] = [['Supplier name', 'Code', 'City', 'Rating', 'Active', 'Since']]
  supplierRows(40).forEach((s, i) => {
    rows.push([
      s.name,
      s.code,
      s.city,
      options.naRatings?.includes(i + 2) ? 'n/a' : s.rating,
      s.active,
      { t: 'n', v: excelDate(s.since.year, s.since.month, s.since.day), z: 'dd/mm/yyyy' },
    ])
  })
  return buildSheet(rows, 'Suppliers')
}

async function signedInBuyer(browserContext: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  await browserContext.loginAs(siraj)
  return { siraj, purchasing }
}

test.group('Choose a file', (group) => {
  group.each.setup(resetState)

  test('A workbook with one sheet', async ({ visit, browserContext }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', suppliersWorkbook())
    await page.getByRole('heading', { name: 'Which row holds the column names?' }).waitFor()
    await page.assertNotExists('text=Which sheet?')
  })
})

test.group('Find the header row', (group) => {
  group.each.setup(resetState)

  test('Header on row 1', async ({ visit, browserContext, assert }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', suppliersWorkbook())
    const header = page.getByRole('row', { name: /Row 1 · header/ })
    await header.waitFor()
    assert.include(await header.innerText(), 'Supplier name')
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    // The data starts below the header: the first sample is row 2's value.
    const nameColumn = page.getByRole('group', { name: 'Supplier name' })
    await nameColumn.waitFor()
    assert.include(await nameColumn.innerText(), 'Supplier 01')
  })
})

test.group('Choose where the rows go', (group) => {
  group.each.setup(resetState)

  test('Into a new table', async ({ visit, browserContext, assert }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers-2026.xlsx', suppliersWorkbook())
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('heading', { name: 'Where should the rows go?' }).waitFor()
    assert.isTrue(await page.getByRole('radio', { name: 'A new table' }).isChecked())
    assert.equal(await page.getByLabel('Table name').inputValue(), 'Suppliers')
    assert.equal(await page.getByLabel('Module').inputValue(), String(purchasing.id))
  })
})

test.group('Review the columns of a new table', (group) => {
  group.each.setup(resetState)

  test('Samples and counts', async ({ visit, browserContext, assert }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', suppliersWorkbook({ naRatings: [17, 31] }))
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()

    const expected: Record<string, { type: string; samples: string[]; fit: string }> = {
      'Supplier name': {
        type: 'Text',
        samples: ['Supplier 01', 'Supplier 02', 'Supplier 03'],
        fit: 'all 40 fit',
      },
      'Code': { type: 'Text', samples: ['SUP-001', 'SUP-002', 'SUP-003'], fit: 'all 40 fit' },
      'Rating': { type: 'Whole number', samples: ['1', '2', '3'], fit: "2 of 40 don't fit" },
      'Active': { type: 'Yes/No', samples: ['No', 'Yes', 'Yes'], fit: 'all 40 fit' },
      'Since': {
        type: 'Date',
        samples: ['01/01/2018', '02/02/2019', '03/03/2020'],
        fit: 'all 40 fit',
      },
    }
    for (const [name, want] of Object.entries(expected)) {
      const card = page.getByRole('group', { name })
      await card.waitFor()
      assert.equal(await card.getByLabel('Type').inputValue(), want.type, name)
      const text = await card.innerText()
      for (const sample of want.samples) assert.include(text, sample, `${name} sample`)
      assert.include(text, want.fit, `${name} count`)
    }
  })
})

test.group('Preview the import', (group) => {
  group.each.setup(resetState)

  test('Everything fits', async ({ visit, browserContext }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', suppliersWorkbook())
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByText('40 will be added').waitFor()
    await page.getByRole('button', { name: 'Import 40 rows' }).waitFor()
  })
})

test.group('Import the rows', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('The new table opens with every row', async ({ visit, browserContext, assert }) => {
    const { purchasing } = await signedInBuyer(browserContext)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(page, 'suppliers.xlsx', suppliersWorkbook())
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Preview import' }).click()
    await page.getByRole('button', { name: 'Import 40 rows' }).click()

    await page.getByText('40 added').waitFor({ timeout: 20_000 })
    await page.getByRole('link', { name: 'Open table' }).click()
    await page.getByRole('heading', { name: 'Suppliers', exact: true }).waitFor()
    await page.getByText('40 records').waitFor()
    assert.equal(await page.getByRole('row').count(), 41) // the header row and 40 records
  })
})
