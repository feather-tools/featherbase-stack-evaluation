/**
 * Choose a file (tasks.md 3.1): formats, and files the app refuses.
 */
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { BROWSER, review, upload } from '#tests/support/api_import'
import {
  buildCsv,
  buildPasswordProtectedWorkbook,
  buildWorkbook,
} from '#tests/support/workbook_builder'
import { supplierList, supplierListAsText } from '#tests/support/suppliers'

async function setUp() {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  return { siraj, purchasing }
}

async function columnsOf(client: any, user: any, moduleId: number, fileName: string, file: Buffer) {
  const uploaded = await upload(client, user, fileName, file)
  uploaded.assertStatus(200)
  const draft = { uploadId: uploaded.body().uploadId, revision: 1, moduleId, browser: BROWSER }
  const header = await review(client, user, draft, 'header')
  const reviewed = await review(client, user, draft, 'columns')
  return { header, columns: reviewed.columns! }
}

test.group('Choose a file', (group) => {
  group.each.setup(resetState)

  test('An .xls file, where .xls is read', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const sheet = [{ name: 'Suppliers', rows: supplierList() }]
    const xlsx = await columnsOf(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildWorkbook(sheet)
    )
    const xls = await columnsOf(
      client,
      siraj,
      purchasing.id,
      'suppliers.xls',
      buildWorkbook(sheet, 'xls')
    )
    assert.isFalse(xls.header.askSheet)
    assert.equal(xls.header.file.format, 'xls')
    assert.deepEqual(xls.header.firstRows, xlsx.header.firstRows)
    const shape = (cols: any[]) => cols.map((c) => [c.name, c.type, c.samples, c.fit])
    assert.deepEqual(shape(xls.columns), shape(xlsx.columns))
  })

  test("An .xls file, where .xls isn't read", async ({ client, assert }) => {
    const { siraj } = await setUp()
    app.config.set('imports.readXls', false)
    try {
      const sheet = [{ name: 'Suppliers', rows: supplierList() }]
      const xls = await upload(client, siraj, 'suppliers.xls', buildWorkbook(sheet, 'xls'))
      xls.assertStatus(422)
      assert.equal(
        xls.body().message,
        'suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that.'
      )
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
      const photo = await upload(client, siraj, 'photo.jpg', jpeg)
      assert.equal(
        photo.body().message,
        "This file isn't a spreadsheet. Upload an .xlsx or .csv file."
      )
    } finally {
      app.config.set('imports.readXls', true)
    }
  })

  test('A .csv file', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const xlsx = await columnsOf(
      client,
      siraj,
      purchasing.id,
      'suppliers.xlsx',
      buildWorkbook([{ name: 'Suppliers', rows: supplierList() }])
    )
    const csv = await columnsOf(
      client,
      siraj,
      purchasing.id,
      'suppliers.csv',
      buildCsv(supplierListAsText())
    )
    assert.isFalse(csv.header.askSheet)
    assert.equal(csv.header.file.format, 'csv')
    assert.deepEqual(
      csv.columns.map((c) => c.name),
      xlsx.columns.map((c) => c.name)
    )
    assert.equal(csv.header.firstRows[1].cells[1], '00042')
    const code = csv.columns.find((c) => c.name === 'Code')!
    assert.equal(code.type, 'text')
    assert.equal(code.samples[0], '00042')
  })

  test('Not a spreadsheet', async ({ client, assert }) => {
    const { siraj } = await setUp()
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ])
    const response = await upload(client, siraj, 'photo.jpg', jpeg)
    response.assertStatus(422)
    assert.equal(
      response.body().message,
      "This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file."
    )
  })

  test('A password-protected workbook', async ({ client, assert }) => {
    const { siraj } = await setUp()
    const response = await upload(client, siraj, 'suppliers.xlsx', buildPasswordProtectedWorkbook())
    response.assertStatus(422)
    assert.equal(
      response.body().message,
      'This workbook is password-protected. Remove the password in Excel and upload it again.'
    )
  })

  test('A sheet over the limit', async ({ client, assert }) => {
    const { siraj, purchasing } = await setUp()
    const rows = [['Name', 'Code'], ...Array.from({ length: 50_001 }, (_, i) => [`S${i}`, `C${i}`])]
    const uploaded = await upload(client, siraj, 'big.xlsx', buildWorkbook([{ name: 'Big', rows }]))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const header = await review(client, siraj, draft, 'header')
    assert.deepEqual(header.blockers, [
      'This sheet has 50,001 rows; the limit is 50,000 per import.',
    ])
    const started = await client.post('/imports').json({ draft }).withCsrfToken().loginAs(siraj)
    started.assertStatus(422)
    assert.equal(
      started.body().message,
      'This sheet has 50,001 rows; the limit is 50,000 per import.'
    )
  })

  test('F1: an expired or unknown upload says so, not "Factory has thrown an error"', async ({
    client,
    assert,
  }) => {
    const { siraj, purchasing } = await setUp()
    const draft = {
      uploadId: '00000000-0000-4000-8000-000000000000',
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const response = await client
      .post('/imports/review')
      .json({ step: 'header', draft })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(404)
    assert.equal(response.body().message, 'This upload has expired. Upload the file again.')
    assert.notInclude(JSON.stringify(response.body()), 'Factory')
  })
})
