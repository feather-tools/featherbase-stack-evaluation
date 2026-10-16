// The API's routes as the route-walking tests send them: a body that passes validation for each.
export const OPEN = [/^\/api\/auth\//, /^\/api\/openapi/] // Better Auth's own routes, and the API document

// Elysia validates a body before a macro's resolve runs, so each route gets a body that passes
// validation: then only the sign-in check can stop it.
export const form = () => { const f = new FormData(); f.append('file', new File(['a,b'], 'a.csv')); return f }
export const BODIES: Record<string, () => BodyInit> = {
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
  'POST /api/tables/:tableId/columns': () => JSON.stringify({ name: 'x', type: 'text' }),
}
export const QUERIES: Record<string, string> = { 'GET /api/imports/destinations': '?q=x' }
