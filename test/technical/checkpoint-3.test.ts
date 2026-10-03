// Technical checks from the final checkpoint (F22-F31), no scenario.
import { describe, expect, test } from 'bun:test'
import { baseUrl, grant, harness, moduleNamed, person, tableNamed, waitForImport } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { excelDate, xlsx } from '../files'
import { and, eq } from 'drizzle-orm'
import { recordHistory } from '../../src/server/db/schema'
import { rowsToFix } from '../rows-to-fix/helpers'
import { byCode, importInto, planInto, products } from '../spreadsheet-import/existing-table'
import { BODIES, OPEN, QUERIES } from './routes'

const message = (e: { value: unknown } | null) => (e?.value as { message?: string } | undefined)?.message

/** Suppliers S-1, S-2 and an empty Orders whose Supplier column links to Suppliers. */
async function ordersLinkingSuppliers() {
  const siraj = await person('Siraj')
  const m = await moduleNamed('Purchasing', [siraj])
  const suppliers = await tableNamed(siraj, m.id, 'Suppliers', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }],
    [{ Code: 'S-1', Name: 'Acme' }, { Code: 'S-2', Name: 'Bharat' }])
  const orders = await tableNamed(siraj, m.id, 'Orders', [
    { name: 'Order', type: 'text', key: true }, { name: 'Supplier', type: 'link', settings: { linkTableId: suppliers.id } }, { name: 'Qty', type: 'whole_number' },
  ])
  return { siraj, m, suppliers, orders }
}

describe('[technical] Final checkpoint', () => {
  test('F22: a file column mapped by name onto an existing link column is read as a link', async () => {
    const { siraj, suppliers, orders } = await ordersLinkingSuppliers()
    const file = [['Order', 'Supplier', 'Qty'], ['O-1', 's-2', 3], ['O-2', 'Acme', 5], ['O-3', 'S-9', 1]]
    const { plan } = await planInto(siraj, orders.id, file, { mode: 'add' })
    expect(plan.columns[1]).toMatchObject({ action: 'map', type: 'link', fitText: "1 of 3 don't fit", samples: ['Bharat', 'Acme', 'S-9'] })
    expect(plan.columns[1].misfits.map((m) => m.reason)).toEqual(['matches no row in Suppliers'])
    const { line } = await importInto(siraj, orders.id, file, { mode: 'add' })
    expect(line.summary).toBe('2 added · 1 sent to Rows to fix')
    const { rows } = await recordsByName(siraj, orders.id)
    expect(rows.map((r) => r.Supplier)).toEqual([suppliers.recordIds[1], suppliers.recordIds[0]])
  })
})

describe('[technical] Bad ids in a path', () => {
  test('F23: every route with an id in its path answers a 4xx with a sentence to "abc" and "1.5"', async () => {
    const { app } = await harness()
    const siraj = await person('Siraj')
    const routes = app.routes.filter((r) => r.path.startsWith('/api/') && r.path.includes('/:') && !OPEN.some((re) => re.test(r.path)))
    expect(routes.length).toBeGreaterThan(10)
    const wrong: string[] = []
    for (const r of routes) for (const param of r.path.match(/:\w+/g)!) for (const bad of ['abc', '1.5']) {
      const key = `${r.method} ${r.path}`
      const path = r.path.replace(/:\w+/g, (p) => (p === param ? bad : '1')) + (QUERIES[key] ?? '')
      const body = BODIES[key]?.()
      const res = await fetch(`${await baseUrl()}${path}`, {
        method: r.method, ...(body ? { body } : {}),
        headers: { cookie: siraj.cookie, ...(typeof body === 'string' ? { 'content-type': 'application/json' } : {}) },
      })
      const said = res.headers.get('content-type')?.includes('json') ? ((await res.json()) as { message?: string }).message : await res.text()
      if (res.status >= 500 || !said?.endsWith('.')) wrong.push(`${r.method} ${path} -> ${res.status} ${said}`)
    }
    expect(wrong).toEqual([])
    const res = await fetch(`${await baseUrl()}/api/imports/abc`, { headers: { cookie: siraj.cookie } })
    expect([res.status, ((await res.json()) as { message: string }).message]).toEqual([422, 'Check the request: importId must be a whole number.'])
  })
})

describe('[technical] Undo and links', () => {
  /** Suppliers with S-3 and S-4 added by an import, and Orders linking to S-3. */
  async function linkedToAdded() {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const suppliers = await tableNamed(siraj, m.id, 'Suppliers', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }], [{ Code: 'S-1', Name: 'Acme' }])
    const { importId } = await importInto(siraj, suppliers.id, [['Code', 'Name'], ['S-3', 'Chola'], ['S-4', 'Deccan']], { mode: 'add' })
    const { data } = await siraj.api.api.tables({ tableId: suppliers.id }).records.get({ query: { limit: 10 } })
    const s3 = data!.rows.find((r) => Object.values(r.values).includes('S-3'))!.id
    const orders = await tableNamed(siraj, m.id, 'Orders', [{ name: 'Order', type: 'text', key: true }, { name: 'Supplier', type: 'link', settings: { linkTableId: suppliers.id } }],
      [{ Order: 'O-1', Supplier: s3 }])
    const warning = async () => (await siraj.api.api.tables({ tableId: suppliers.id }).imports({ importId }).undo.get()).data!
    const undo = () => siraj.api.api.tables({ tableId: suppliers.id }).imports({ importId }).undo.post()
    const total = async () => (await siraj.api.api.tables({ tableId: suppliers.id }).records.get({ query: { limit: 1 } })).data!.total
    return { siraj, suppliers, orders, warning, undo, total }
  }

  test('S5: undo is refused while rows link to rows the import added, and removes nothing', async () => {
    const { warning, undo, total } = await linkedToAdded()
    expect(await warning()).toMatchObject({ canUndo: false, lines: ['This removes the 2 rows this import added.', '1 row of Orders links to rows this import added.'] })
    const refused = await undo()
    expect([refused.error?.status, message(refused.error)]).toEqual([422, '1 row of Orders links to rows this import added.'])
    expect(await total()).toBe(3)
  })

  test('F24: a table in the trash that links to the added rows refuses the undo too, and is named', async () => {
    const { siraj, orders, warning, undo, total } = await linkedToAdded()
    expect((await siraj.api.api.tables({ tableId: orders.id }).remove.post()).error).toBeNull()
    expect(await warning()).toMatchObject({ canUndo: false, lines: ['This removes the 2 rows this import added.', '1 row of Orders (in the trash) links to rows this import added.'] })
    const refused = await undo()
    expect([refused.error?.status, message(refused.error)]).toEqual([422, '1 row of Orders (in the trash) links to rows this import added.'])
    expect(await total()).toBe(3)
  })
})

describe('[technical] Matching keeps the stored key', () => {
  test('F25, S2: a key in another case or with spaces matches, keeps its stored spelling, and alone changes nothing', async () => {
    const { siraj, table } = await products()
    const file = [['Code', 'Price'], ['p-101', 100], ['P-102 ', 999], ['P-900', 5]]
    const { plan } = await planInto(siraj, table.id, file, { mode: 'update' })
    expect(plan.preview.counts).toEqual({ added: 0, updated: 1, unchanged: 1, toFix: 1 })
    const { line } = await importInto(siraj, table.id, file, { mode: 'update' })
    expect(line.summary).toBe('1 updated · 1 unchanged · 1 sent to Rows to fix')
    const { rows } = await byCode(siraj, table.id)
    expect([rows['P-101']?.Code, rows['P-102']?.Code, rows['P-102']?.Price]).toEqual(['P-101', 'P-102', '999'])
    const { db } = await harness()
    const [h] = await db.select().from(recordHistory).where(and(eq(recordHistory.tableId, table.id), eq(recordHistory.kind, 'updated')))
    expect(Object.keys(h.changes as object)).toEqual([String(table.columns.find((c) => c.name === 'Price')!.id)])
    // the row that matches nothing can only update: it never says it will be added
    const waiting = await rowsToFix(siraj, table.id)
    expect(waiting.rows.map((r) => [r.action, r.problemText])).toEqual([['update', 'Code: “P-900” matches no row in Products']])
  })
})

describe('[technical] One row', () => {
  test('F27: counts of one say "row"', async () => {
    const { siraj, table } = await products()
    const file = [['Code', 'Price'], ['P-101', 555], ['P-901', 1]]
    const { plan } = await planInto(siraj, table.id, file, { mode: 'add-or-update' })
    expect([plan.preview.warnings, plan.preview.button]).toEqual([["1 row will be updated. Undo can't restore its old values."], 'Import 2 rows'])
    const { importId } = await importInto(siraj, table.id, file, { mode: 'add-or-update' })
    const { data } = await siraj.api.api.tables({ tableId: table.id }).imports({ importId }).undo.get()
    expect(data!.lines).toEqual(['This removes the 1 row this import added.', "1 row was updated; undo can't restore its old values"])
    const one = await planInto(siraj, table.id, [['Code', 'Price'], ['P-777', 1]], { mode: 'add' })
    expect(one.plan.preview.button).toBe('Import 1 row')
  })
})

describe('[technical] Unknown fixes', () => {
  test('F28: a fix for a problem code that doesn\'t exist is refused', async () => {
    const { siraj, table } = await products()
    const res = await siraj.api.api.tables({ tableId: table.id })['rows-to-fix'].fixes.post({ fix: { kind: 'fill', columnId: table.columns[1].id, code: 'nonsense', value: 'x' } } as never)
    expect([res.error?.status, message(res.error)]).toEqual([422, "Check the request: fix.code isn't one of the allowed values."])
  })
})

describe('[technical] A date is shown as its cell shows it (V8, decision 1f)', () => {
  test("V8: dates show in their cells' order, not the viewer's", async () => {
    const asha = await person('Asha', { dateOrder: 'day/month' })
    const m = await moduleNamed('Purchasing', [asha])
    const file = [
      ['Code', 'Shipped', 'Logged', 'Ordered', 'Due'],
      ['A-1', excelDate(2024, 6, 14, 0, 0, 0, 0, 'm/d/yyyy'), excelDate(2024, 6, 14, 9, 45, 0, 0, 'mm/dd/yyyy hh:mm'), excelDate(2024, 6, 14, 0, 0, 0, 0, 'yyyy-mm-dd'), '12/25/2020'],
      ['A-2', excelDate(2024, 7, 2, 0, 0, 0, 0, 'm/d/yyyy'), excelDate(2024, 7, 2, 18, 5, 0, 0, 'mm/dd/yyyy hh:mm'), excelDate(2024, 7, 2, 0, 0, 0, 0, 'yyyy-mm-dd'), '11/02/2021'],
    ]
    const choices = { startedFromModuleId: m.id, destination: { kind: 'new' as const, name: 'Shipments' }, columns: { '5': { type: 'date' as const } } }
    const { plan } = await planFor(asha, 'shipments.xlsx', xlsx(file), choices)
    expect(plan.columns.slice(1).map((c) => c.samples[0])).toEqual(['06/14/2024', '06/14/2024 09:45', '2024-06-14', '12/25/2020'])
    const { line } = await runImport(asha, 'shipments.xlsx', xlsx(file), choices)
    // a viewer whose own order is month/day sees the same
    const sam = await person('Sam', { dateOrder: 'month/day' })
    await grant(line.tableId!, sam, ['view'])
    const { data } = await sam.api.api.tables({ tableId: line.tableId! }).get()
    expect(data!.columns.slice(1).map((c) => c.settings.dateShownAs)).toEqual(['month/day', 'month/day', 'year/month/day', 'month/day'])
    const asSam = { timeZone: 'Asia/Kolkata', dateOrder: 'month/day' as const }
    const shown = (await import('../../src/shared/display')).display
    expect(data!.columns.slice(1).map((c) => shown(c.type === 'datetime' ? '2024-07-02T12:35:00.000Z' : '2024-07-02', c, asSam)))
      .toEqual(['07/02/2024', '07/02/2024 18:05', '2024-07-02', '07/02/2024'])
    const asAsha = { timeZone: 'Asia/Kolkata', dateOrder: 'day/month' as const }
    expect(shown('2024-07-02', data!.columns[1], asAsha)).toBe('07/02/2024')
  })
})

describe('[technical] Undo while an import runs', () => {
  test('undo waits briefly for a running import, then says so (Q27), never a 500', async () => {
    const { siraj, table } = await products()
    const { importId } = await importInto(siraj, table.id, [['Code', 'Name'], ['P-801', 'Pin']], { mode: 'add' })
    const s = await harness()
    let letGo = () => {}
    let holding = false
    s.faults.afterBatch = () => new Promise<void>((resolve) => { holding = true; letGo = resolve })
    try {
      const { fileId, plan } = await planInto(siraj, table.id, [['Code', 'Name'], ['P-802', 'Peg']], { mode: 'add' })
      const started = await siraj.api.api.imports.post({ choices: { fileId, destination: { kind: 'existing', tableId: table.id }, mode: 'add' }, previewed: plan.stamp })
      for (let i = 0; i < 200 && !holding; i++) await Bun.sleep(25)
      const res = await siraj.api.api.tables({ tableId: table.id }).imports({ importId }).undo.post()
      expect([res.error?.status as number, message(res.error)]).toEqual([423, 'An import into Products is running; try again in a moment.'])
      s.faults.afterBatch = undefined
      letGo()
      await waitForImport(siraj, started.data!.importId)
      expect((await siraj.api.api.tables({ tableId: table.id }).imports({ importId }).undo.post()).error).toBeNull()
    } finally {
      s.faults.afterBatch = undefined
      letGo()
    }
  }, 30_000)
})
