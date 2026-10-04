import { describe, expect, test } from 'bun:test'
import officeCrypto from 'officecrypto-tool'
import { baseUrl, moduleNamed, person, uploadFile, type Person } from '../harness'
import { planFor } from '../imports'
import { suppliers, workbook, xlsx } from '../files'
import { writeWorkbook } from '../../src/server/spreadsheet'

async function setUp() {
  const siraj = await person('Siraj')
  const purchasing = await moduleNamed('Purchasing', [siraj])
  return { siraj, purchasing }
}

/** The supplier list with codes like 00042. */
const supplierList = () => {
  const rows = suppliers(12)
  rows[1][1] = '00042'
  return rows
}
const columnsOf = (plan: Awaited<ReturnType<typeof planFor>>['plan']) =>
  plan.columns.map((c) => ({ name: c.name, samples: c.samples, fitText: c.fitText }))

async function uploadRefusal(p: Person, name: string, bytes: Uint8Array) {
  const { error } = await p.api.api.imports.files.post({ file: new File([bytes as Uint8Array<ArrayBuffer>], name) })
  return (error?.value as { message?: string } | undefined)?.message
}

describe('Choose a file', () => {
  test('A workbook with one sheet', async () => {
    const { siraj, purchasing } = await setUp()
    const fileId = await uploadFile(siraj, 'suppliers.xlsx', xlsx(suppliers()))
    const { data, error } = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: purchasing.id })
    expect(error).toBeNull()
    expect(data!.steps[0]).toBe('header') // straight to choosing the header row: no sheet step
    expect(data!.file.sheets).toHaveLength(1)
  })

  test('An .xls file, where .xls is read', async () => {
    const { siraj, purchasing } = await setUp()
    const fromXlsx = await planFor(siraj, 'suppliers.xlsx', workbook([{ name: 'Sheet1', rows: supplierList() }], 'xlsx'), { startedFromModuleId: purchasing.id })
    const fromXls = await planFor(siraj, 'suppliers.xls', workbook([{ name: 'Sheet1', rows: supplierList() }], 'xls'), { startedFromModuleId: purchasing.id })
    expect(fromXls.plan.steps[0]).toBe('header')
    expect(columnsOf(fromXls.plan)).toEqual(columnsOf(fromXlsx.plan))
    expect(fromXls.plan.columns.map((c) => c.type)).toEqual(fromXlsx.plan.columns.map((c) => c.type))
  })

  test('A .csv file', async () => {
    const { siraj, purchasing } = await setUp()
    const fromXlsx = await planFor(siraj, 'suppliers.xlsx', xlsx(supplierList()), { startedFromModuleId: purchasing.id })
    const csv = writeWorkbook([{ name: 'Sheet1', rows: supplierList() }], 'csv')
    const fromCsv = await planFor(siraj, 'suppliers.csv', csv, { startedFromModuleId: purchasing.id })
    expect(fromCsv.plan.steps[0]).toBe('header')
    expect(fromCsv.plan.columns.map((c) => c.name)).toEqual(fromXlsx.plan.columns.map((c) => c.name))
    expect(fromCsv.plan.header.firstRows[1][1]).toBe('00042') // every value is read as text
    expect(fromCsv.plan.columns[1].samples[0]).toBe('00042')
  })

  const threeSheets = () => workbook([
    { name: 'Read me', rows: [['These are our suppliers.'], ['Updated monthly.']] },
    { name: 'Suppliers', rows: suppliers(5) },
    { name: 'Archive', rows: [['Old name', 'Old code'], ['Gone Traders', 'X-1'], ['Lost Metals', 'X-2']], hidden: true },
  ])

  test('Several sheets', async () => {
    const { siraj, purchasing } = await setUp()
    const { plan } = await planFor(siraj, 'suppliers.xlsx', threeSheets(), { startedFromModuleId: purchasing.id })
    expect(plan.file.sheet).toBe('Suppliers')
    expect(plan.steps[0]).toBe('sheet')
    expect(plan.file.sheets).toEqual([
      { name: 'Read me', hidden: false, rows: 2 },
      { name: 'Suppliers', hidden: false, rows: 6 },
      { name: 'Archive', hidden: true, rows: 3 },
    ])
  })

  test('I choose another sheet', async () => {
    const { siraj, purchasing } = await setUp()
    const { plan } = await planFor(siraj, 'suppliers.xlsx', threeSheets(), { startedFromModuleId: purchasing.id, sheet: 'Archive' })
    expect(plan.file.sheet).toBe('Archive')
    expect(plan.columns.map((c) => c.name)).toEqual(['Old name', 'Old code'])
    expect(plan.header.dataRows).toBe(2)
  })

  test('Not a spreadsheet', async () => {
    const { siraj } = await setUp()
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1])
    expect(await uploadRefusal(siraj, 'photo.jpg', jpeg)).toBe("This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file.")
    expect(await uploadRefusal(siraj, 'photo.xlsx', jpeg)).toBe("This file isn't a spreadsheet. Upload an .xlsx, .xls or .csv file.")
  })

  test('A password-protected workbook', async () => {
    const { siraj } = await setUp()
    const locked: Buffer = await officeCrypto.encrypt(Buffer.from(xlsx(suppliers(3))), { password: 'secret' })
    expect(await uploadRefusal(siraj, 'suppliers.xlsx', new Uint8Array(locked)))
      .toBe('This workbook is password-protected. Remove the password in Excel and upload it again.')
  })

  test('A sheet over the limit', async () => {
    const { siraj, purchasing } = await setUp()
    const rows: (string | number)[][] = [['Name', 'Code']]
    for (let i = 1; i <= 50_001; i++) rows.push([`S${i}`, i])
    const { fileId, plan } = await planFor(siraj, 'big.xlsx', xlsx(rows), { startedFromModuleId: purchasing.id })
    expect(plan.file.problem).toBe('This sheet has 50,001 rows; the limit is 50,000 per import.')
    expect(plan.preview.canImport).toBe(false)
    const { error } = await siraj.api.api.imports.post({ choices: { fileId, startedFromModuleId: purchasing.id }, previewed: plan.stamp })
    expect((error?.value as { message: string }).message).toBe('This sheet has 50,001 rows; the limit is 50,000 per import.')
  }, 60_000)

  test('Only a one-column sheet', async () => {
    const { siraj, purchasing } = await setUp()
    const file = workbook([{ name: 'Old', rows: [['Name', 'Code'], ['A', 1]], hidden: true }, { name: 'Empty', rows: [] }, { name: 'Notes', rows: [['Notes'], ['call back'], ['paid']] }])
    const { plan } = await planFor(siraj, 'notes.xlsx', file, { startedFromModuleId: purchasing.id })
    expect(plan.file.sheet).toBe('Notes')
  })

  test("Empty rows don't count towards the limit", async () => {
    const { siraj, purchasing } = await setUp()
    const rows: unknown[][] = [['Name', 'Code']]
    for (let i = 1; i <= 50_000; i++) rows.push([`S${i}`, i])
    for (let i = 0; i < 200; i++) rows.push([{ t: 'z', z: '0.00' }, { t: 'z', z: '@' }]) // formatted, but empty
    const { plan } = await planFor(siraj, 'big.xlsx', xlsx(rows as never), { startedFromModuleId: purchasing.id })
    expect([plan.file.problem, plan.header.dataRows, plan.preview.canImport, plan.preview.counts.added]).toEqual([undefined, 50_000, true, 50_000])
  }, 60_000)

  test('A file over 50 MB', async () => {
    const { siraj } = await setUp()
    const big = new Uint8Array(60 * 1024 * 1024)
    big.set([0x50, 0x4b, 0x03, 0x04]) // a zip's first bytes, so only its size is wrong
    expect(await uploadRefusal(siraj, 'huge.xlsx', big)).toBe('This file is larger than 50 MB.')
  }, 60_000)
})

describe('[technical] Files over the server\'s own limit (F35)', () => {
  test('an upload far over 50 MB gets the same sentence, not a bare 413', async () => {
    const siraj = await person('Siraj')
    const big = new Uint8Array(150 * 1024 * 1024)
    const form = new FormData()
    form.append('file', new File([big], 'huge.csv'))
    const res = await fetch(`${await baseUrl()}/api/imports/files`, { method: 'POST', body: form, headers: { cookie: siraj.cookie } })
    expect(res.status).toBe(413)
    expect(((await res.json()) as { message: string }).message).toBe('This file is larger than 50 MB.')
  }, 60_000)
})
