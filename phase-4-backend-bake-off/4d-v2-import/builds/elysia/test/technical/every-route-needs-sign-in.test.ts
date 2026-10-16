// Technical check, no scenario: every API route needs a signed-in person (design.md §7). Walks the
// routes Elysia registered, so a new route without a macro fails here.
import { describe, expect, test } from 'bun:test'
import { baseUrl, harness } from '../harness'

import { BODIES, OPEN, QUERIES } from './routes'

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
      const res = await fetch(`${await baseUrl()}${path}`, {
        method: r.method, ...(body ? { body } : {}),
        ...(typeof body === 'string' ? { headers: { 'content-type': 'application/json' } } : {}),
      })
      if (res.status !== 401) open.push(`${r.method} ${r.path} -> ${res.status}`)
    }
    expect(open).toEqual([])
  })
})
