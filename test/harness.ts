// One server per test run, against the throwaway database preload.ts created, listening on a free
// local port: tests reach it over HTTP through Eden Treaty, as the browser does, signed in as users
// they create. (In-process app.handle takes another path through Elysia; F23 hid there.)
import { treaty } from '@elysiajs/eden'
import { eq } from 'drizzle-orm'
import { moduleGrants, modules, tableGrants, user } from '../src/server/db/schema'
import type { App } from '../src/server/http/app'
import { createServer, type Server } from '../src/server/server'
import type { Right } from '../src/shared/types'

let server: Server | undefined
let base = ''
let seq = 0

export async function harness(): Promise<Server> {
  if (!server) {
    server = await createServer({
      databaseUrl: Bun.env.TEST_DATABASE_URL!,
      authSecret: 'test-secret-test-secret-test-secret',
      baseURL: 'http://localhost',
      faults: {},
    })
    server.app.listen({ hostname: '127.0.0.1', port: 0 })
    base = `http://127.0.0.1:${server.app.server!.port}`
  }
  return server
}

/** The test server's address, for raw requests. */
export async function baseUrl() {
  await harness()
  return base
}

export async function closeHarness() {
  if (server) {
    await server.app.stop(true)
    await server.stop(true, 5_000)
  }
  server = undefined
}

export type Person = { id: string; name: string; email: string; cookie: string; api: ReturnType<typeof treaty<App>> }

/** A signed-in person, with optional profile settings, and an Eden client carrying their cookie. */
export async function person(name: string, opts: { admin?: boolean; timeZone?: string; dateOrder?: string; country?: string } = {}): Promise<Person> {
  const s = await harness()
  const email = `${name.toLowerCase().replace(/\W/g, '')}.${process.pid}.${++seq}@test.local`
  const res = await s.auth.api.signUpEmail({ body: { name, email, password: 'test-password-123' }, asResponse: true })
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const { id } = ((await res.json()) as { user: { id: string } }).user
  await s.db.update(user).set({
    role: opts.admin ? 'admin' : 'user', timeZone: opts.timeZone ?? 'Asia/Kolkata',
    dateOrder: opts.dateOrder ?? 'day/month', country: opts.country ?? 'IN',
  }).where(eq(user.id, id))
  // parseDate off: Eden would otherwise turn date-looking text ("14/06/2024") into Date objects
  const api = treaty<App>(base, { headers: { cookie }, parseDate: false })
  return { id, name, email, cookie, api }
}

/** A raw request through the app, for downloads Eden doesn't model. */
export async function fetchAs(p: Person, path: string) {
  return fetch(`${await baseUrl()}${path}`, { headers: { cookie: p.cookie } })
}

export async function moduleNamed(name: string, creators: Person[] = []) {
  const s = await harness()
  const [m] = await s.db.insert(modules).values({ name }).returning()
  for (const p of creators) await s.db.insert(moduleGrants).values({ moduleId: m.id, userId: p.id, canCreateTables: true })
  return { id: m.id, name }
}

export async function grant(tableId: number, p: Person, rights: Right[]) {
  const s = await harness()
  await s.db.insert(tableGrants).values({ tableId, userId: p.id, rights }).onConflictDoUpdate({ target: [tableGrants.tableId, tableGrants.userId], set: { rights } })
}

/** Upload a file through the API, as the browser does. */
export async function uploadFile(p: Person, name: string, bytes: Uint8Array) {
  const { data, error } = await p.api.api.imports.files.post({ file: new File([bytes as Uint8Array<ArrayBuffer>], name) })
  if (error) throw new Error(`upload failed: ${JSON.stringify(error.value)}`)
  return data.fileId
}

/** Wait until an import's line leaves Importing. */
export async function waitForImport(p: Person, importId: number, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs
  for (;;) {
    const { data, error } = await p.api.api.imports({ importId }).get()
    if (error) throw new Error(JSON.stringify(error.value))
    if (data.status !== 'importing') return data
    if (Date.now() > until) throw new Error(`import ${importId} still importing`)
    await Bun.sleep(50)
  }
}

/** An existing table with records, made through the real designs and records modules. */
export async function tableNamed(
  owner: Person, moduleId: number, name: string, columns: import('../src/server/designs').ColumnSpec[],
  rows: Record<string, import('../src/shared/types').Stored>[] = [],
) {
  const s = await harness()
  const { createTable, lockTable } = await import('../src/server/designs')
  const { saveRows } = await import('../src/server/records')
  return s.db.transaction(async (tx) => {
    const design = await createTable(tx, { moduleId, name, columns }, owner.id)
    await lockTable(tx, design.id)
    const idOf = new Map(design.columns.map((c) => [c.name, String(c.id)]))
    const saved = await saveRows(tx, design, rows.map((r, i) => ({
      ref: null, rowNumber: i + 2, action: 'add' as const,
      values: Object.fromEntries(Object.entries(r).map(([k, v]) => [idOf.get(k)!, { kind: 'value' as const, value: v }])),
    })), owner.id)
    const bad = saved.filter((o) => o.kind !== 'add')
    if (bad.length) throw new Error(`tableNamed: rows didn't fit: ${JSON.stringify(bad[0].problems)}`)
    return { ...design, recordIds: saved.map((o) => o.recordId!) }
  })
}
