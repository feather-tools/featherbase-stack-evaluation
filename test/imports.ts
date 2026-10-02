// Running a whole import through the API, as the browser does: upload, plan, start, wait.
import type { ImportChoices } from '../src/server/imports'
import { uploadFile, waitForImport, type Person } from './harness'

export async function planFor(p: Person, fileName: string, bytes: Uint8Array, choices: Omit<ImportChoices, 'fileId'> = {}) {
  const fileId = await uploadFile(p, fileName, bytes)
  const { data, error } = await p.api.api.imports.plan.post({ fileId, ...choices })
  if (error) throw new Error(`plan failed: ${JSON.stringify(error.value)}`)
  return { fileId, plan: data }
}

export async function runImport(p: Person, fileName: string, bytes: Uint8Array, choices: Omit<ImportChoices, 'fileId'> = {}) {
  const { fileId, plan } = await planFor(p, fileName, bytes, choices)
  const { data, error } = await p.api.api.imports.post({ choices: { fileId, ...choices }, previewed: plan.stamp })
  if (error) throw new Error(`start failed: ${JSON.stringify(error.value)}`)
  const line = await waitForImport(p, data.importId)
  return { plan, line, importId: data.importId }
}

/** Every record of a table, with values keyed by column name. */
export async function recordsByName(p: Person, tableId: number) {
  const { data: table } = await p.api.api.tables({ tableId }).get()
  const { data } = await p.api.api.tables({ tableId }).records.get({ query: { limit: 500 } })
  const nameOf = new Map(table!.columns.map((c) => [String(c.id), c.name]))
  return {
    table: table!,
    total: data!.total,
    rows: data!.rows.map((r) => Object.fromEntries(Object.entries(r.values).map(([k, v]) => [nameOf.get(k)!, v]))),
  }
}
