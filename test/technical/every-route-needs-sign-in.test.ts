// Technical check, no scenario: every API route needs a signed-in person (design.md §7). Walks the
// routes Elysia registered, so a new route without a macro fails here.
import { describe, expect, test } from 'bun:test'
import { harness } from '../harness'

const OPEN = [/^\/api\/auth\//, /^\/api\/openapi/] // Better Auth's own routes, and the API document

// Elysia validates a body before a macro's resolve runs, so each route gets a body that passes
// validation: then only the sign-in check can stop it.
const form = () => { const f = new FormData(); f.append('file', new File(['a,b'], 'a.csv')); return f }
const BODIES: Record<string, () => BodyInit> = {
  'POST /api/imports/files': form,
  'POST /api/imports/plan': () => JSON.stringify({ fileId: 1 }),
  'POST /api/imports/': () => JSON.stringify({ choices: { fileId: 1 }, previewed: { designVersion: null, toFix: 0, updated: 0 } }),
  'PATCH /api/tables/:tableId/rows-to-fix/:rowId': () => JSON.stringify({ cells: {}, version: 1 }),
  'POST /api/tables/:tableId/rows-to-fix/fixes': () => JSON.stringify({ fix: { kind: 'round', columnId: 1, code: 'has_decimals' } }),
  'POST /api/tables/:tableId/rows-to-fix/discard': () => JSON.stringify({ rowIds: [1], reason: 'x' }),
  'PATCH /api/me/settings': () => JSON.stringify({}),
  'POST /api/imports/:importId/run-again': () => JSON.stringify({}),
  'POST /api/tables/:tableId/rows-to-fix/assign': () => JSON.stringify({ rowIds: [1], userId: null }),
  'POST /api/tables/:tableId/rows-to-fix/:rowId/comments': () => JSON.stringify({ body: 'x' }),
}
const QUERIES: Record<string, string> = { 'GET /api/imports/destinations': '?q=x' }

describe('[technical] Every route needs sign-in', () => {
  test('each /api route answers 401 to a request with no session', async () => {
    const { app } = await harness()
    const routes = app.routes.filter((r) => r.path.startsWith('/api/') && !OPEN.some((re) => re.test(r.path)))
    expect(routes.length).toBeGreaterThan(10)
    const open: string[] = []
    for (const r of routes) {
      const key = `${r.method} ${r.path}`
      const path = r.path.replace(/:\w+/g, '1') + (QUERIES[key] ?? '')
      const body = BODIES[key]?.()
      const res = await app.handle(new Request(`http://localhost${path}`, {
        method: r.method, ...(body ? { body } : {}),
        ...(typeof body === 'string' ? { headers: { 'content-type': 'application/json' } } : {}),
      }))
      if (res.status !== 401) open.push(`${r.method} ${r.path} -> ${res.status}`)
    }
    expect(open).toEqual([])
  })
})
