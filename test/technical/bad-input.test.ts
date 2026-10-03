// Technical checks, no scenario: bad input gets a 4xx with a plain message, never a 500 or a leak
// of internals (checkpoint 1 verification, F1-F12).
import { describe, expect, test } from 'bun:test'
import { treaty } from '@elysiajs/eden'
import { sql } from 'drizzle-orm'
import { createApp } from '../../src/server/http/app'
import { harness, moduleNamed, person, tableNamed, uploadFile, waitForImport } from '../harness'
import { planFor } from '../imports'
import { suppliers, xlsx } from '../files'

const messageOf = (error: { status: unknown; value: unknown } | null) => (error?.value as { message?: string } | undefined)?.message
const statusOf = (error: { status: unknown } | null) => error?.status as number | undefined

async function setUp() {
  const siraj = await person('Siraj')
  const m = await moduleNamed('Purchasing', [siraj])
  const fileId = await uploadFile(siraj, 'suppliers.xlsx', xlsx(suppliers(3)))
  return { siraj, m, fileId }
}
const stamp = { designVersion: null, toFix: 0, updated: 0 }

describe('[technical] Bad input', () => {
  test('F1: an unknown or another person\'s file id is a 404', async () => {
    const { siraj, m, fileId } = await setUp()
    const sam = await person('Sam')
    for (const [who, id] of [[siraj, 999_999], [sam, fileId]] as const) {
      const plan = await who.api.api.imports.plan.post({ fileId: id, startedFromModuleId: m.id })
      expect([statusOf(plan.error), messageOf(plan.error)]).toEqual([404, 'Not found.'])
      const start = await who.api.api.imports.post({ choices: { fileId: id }, previewed: stamp })
      expect([statusOf(start.error), messageOf(start.error)]).toEqual([404, 'Not found.'])
    }
  })

  test('F2: an id past int4 is a 4xx, and an unexpected database error never reaches the body', async () => {
    const { siraj } = await setUp()
    const { error } = await siraj.api.api.imports({ importId: 99_999_999_999 }).get()
    expect(statusOf(error)).toBeGreaterThanOrEqual(400)
    expect(statusOf(error)).toBeLessThan(500)
    expect(JSON.stringify(error!.value)).not.toContain('select')
    // a database that fails: the body is a plain message with no SQL or parameters
    const s = await harness()
    const broken = new Proxy(s.db, { get: (t, k) => (k === 'select' || k === 'selectDistinct' ? () => { throw new Error('Failed query: select secret from users params: hunter2') } : Reflect.get(t, k)) })
    const app = createApp({ ...s, db: broken as typeof s.db })
    const res = await treaty(app, { headers: { cookie: siraj.cookie }, parseDate: false }).api.modules.get()
    expect(statusOf(res.error)).toBe(500)
    expect(res.error!.value as unknown).toEqual({ message: 'Something went wrong on our side. Nothing was changed; try again.' })
  })

  test('F3: an empty upload is refused with a message', async () => {
    const { siraj } = await setUp()
    const { error } = await siraj.api.api.imports.files.post({ file: new File([], 'empty.xlsx') })
    expect([statusOf(error), messageOf(error)]).toEqual([422, 'This file is empty.'])
  })

  test('F4: an unknown type, or a link with no table, is refused with a message', async () => {
    const { siraj, m, fileId } = await setUp()
    const banana = await siraj.api.api.imports.plan.post({ fileId, columns: { '1': { type: 'banana' as never } } })
    expect(statusOf(banana.error)).toBe(422)
    expect(messageOf(banana.error)).toBeString()
    const link = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, columns: { '1': { type: 'link' } } })
    expect([statusOf(link.error), messageOf(link.error)]).toEqual([422, 'Choose the table Name links to.'])
  })

  test('F5: an unknown time zone or phone country is refused with a message', async () => {
    const { siraj, m, fileId } = await setUp()
    const tz = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, columns: { '5': { reading: { timeZone: 'Mars/Olympus' } } } })
    expect([statusOf(tz.error), messageOf(tz.error)]).toEqual([422, '"Mars/Olympus" isn\'t a time zone.'])
    const country = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, columns: { '1': { reading: { phoneCountry: 'ZZ' } } } })
    expect([statusOf(country.error), messageOf(country.error)]).toEqual([422, '"ZZ" isn\'t a country.'])
  })

  test('F6: names that clash are caught on the review, and a job that fails says why', async () => {
    const { siraj, m } = await setUp()
    const { plan } = await planFor(siraj, 's.xlsx', xlsx([['Name', 'name', 'Rating'], ['a', 'b', 1]]), { startedFromModuleId: m.id })
    expect(plan.columns.map((c) => c.name)).toEqual(['Name', 'name (2)', 'Rating'])
    const renamed = await planFor(siraj, 's.xlsx', xlsx([['Name', 'Town'], ['a', 'b']]), { startedFromModuleId: m.id, columns: { '2': { name: ' NAME ' } } })
    // a clash is saved with " (2)" rather than refused (spec 80c8cec, "Two columns with one name")
    expect([renamed.plan.columns[1].name, renamed.plan.preview.canImport]).toEqual(['NAME (2)', true])
    // anything the job can still hit marks the import Interrupted with a reason
    const s = await harness()
    s.faults.failAfterRow = 1
    try {
      const { fileId, plan: p } = await planFor(siraj, 's.xlsx', xlsx(suppliers(3)), { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Fails' } })
      const { data } = await siraj.api.api.imports.post({ choices: { fileId, startedFromModuleId: m.id, destination: { kind: 'new', name: 'Fails' } }, previewed: p.stamp })
      const line = await waitForImport(siraj, data!.importId)
      expect(line.status).toBe('interrupted')
      expect(line.interruptedReason).toBe('The import stopped before it finished. Nothing was saved.')
    } finally {
      s.faults.failAfterRow = undefined
    }
  })

  test('F7: a blank table or column name is refused', async () => {
    const { siraj, m, fileId } = await setUp()
    const table = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, destination: { kind: 'new', name: '   ' } })
    expect(table.data!.destination).toMatchObject({ problem: 'Give the table a name.' })
    expect(table.data!.preview.canImport).toBe(false)
    const column = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, columns: { '1': { name: '   ' } } })
    expect(column.data!.preview.problem).toBe('Give every column a name.')
  })

  test('F9: only real currency codes are accepted', async () => {
    const { siraj, m, fileId } = await setUp()
    const { error } = await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, columns: { '3': { type: 'currency', settings: { currency: 'XYZ' } } } })
    expect([statusOf(error), messageOf(error)]).toEqual([422, '"XYZ" isn\'t a currency.'])
  })

  test('F10: a validation error carries a message', async () => {
    const { siraj } = await setUp()
    const { error } = await siraj.api.api.imports.plan.post({ fileId: 'abc' as never })
    expect(statusOf(error)).toBe(422)
    expect(messageOf(error)).toBe('Check the request: fileId must be a whole number.')
  })

  test('F11: the losing side of a same-name race uses the decided wording, and offers the table', async () => {
    const { siraj, m } = await setUp()
    const file = xlsx(suppliers(5))
    const choices = { startedFromModuleId: m.id, destination: { kind: 'new' as const, name: 'Same name' } }
    const a = await planFor(siraj, 'a.xlsx', file, choices)
    const b = await planFor(siraj, 'b.xlsx', file, choices)
    const [ra, rb] = await Promise.all([
      siraj.api.api.imports.post({ choices: { fileId: a.fileId, ...choices }, previewed: a.plan.stamp }),
      siraj.api.api.imports.post({ choices: { fileId: b.fileId, ...choices }, previewed: b.plan.stamp }),
    ])
    const lines = await Promise.all([waitForImport(siraj, ra.data!.importId), waitForImport(siraj, rb.data!.importId)])
    const loser = lines.find((l) => l.status === 'interrupted')!
    const winner = lines.find((l) => l.status === 'done')!
    expect(loser.interruptedReason).toBe('Purchasing already has a table called Same name.')
    expect(loser.offer).toEqual({ tableId: winner.tableId!, label: 'Import into Same name' })
  }, 30_000) // two real jobs, run one after the other by the queue's group

  test('F12: a preview writes no Import line, record, file or id', async () => {
    const { siraj, m } = await setUp()
    const products = await tableNamed(siraj, m.id, 'Products', [{ name: 'Code', type: 'text', key: true }, { name: 'Name', type: 'text' }], [{ Code: 'P-1', Name: 'Bolt' }])
    const s = await harness()
    const snapshot = async () => (await s.db.execute<Record<string, string>>(sql.raw(`select
      (select count(*) from imports) as imports, (select count(*) from import_progress) as progress,
      (select count(*) from import_columns) as cols, (select count(*) from rows_to_fix) as waiting,
      (select count(*) from tables) as tables, (select count(*) from record_history) as history,
      (select count(*) from t_${products.id}) as records, (select last_value from t_${products.id}_id_seq) as next_id`))).rows[0]
    const fileId = await uploadFile(siraj, 'products.xlsx', xlsx([['Code', 'Name'], ['P-2', 'Nut'], ['P-3', 'Washer']]))
    const before = await snapshot()
    for (const destination of [undefined, { kind: 'new' as const, name: 'Elsewhere' }])
      await siraj.api.api.imports.plan.post({ fileId, startedFromModuleId: m.id, ...(destination ? { destination } : {}) })
    expect(await snapshot()).toEqual(before)
  })
})
