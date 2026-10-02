/**
 * Drive an import through the HTTP API, as the wizard does, for functional tests.
 */
import type { ApiClient } from '@japa/api-client'
import type User from '#models/user'
import Import from '#models/import'
import type { ImportDraft, Review, ReviewStep } from '#shared/review'

export const BROWSER = { timeZone: 'Asia/Kolkata', locale: 'en-IN' }

export async function upload(client: ApiClient, user: User, fileName: string, contents: Buffer) {
  const response = await client
    .post('/imports/uploads')
    .file('file', contents, { filename: fileName })
    .accept('json')
    .withCsrfToken()
    .loginAs(user)
  return response
}

export async function review(client: ApiClient, user: User, draft: ImportDraft, step: ReviewStep) {
  const response = await client
    .post('/imports/review')
    .accept('json')
    .json({ step, draft })
    .withCsrfToken()
    .loginAs(user)
  response.assertStatus(200)
  return response.body() as Review
}

export async function start(client: ApiClient, user: User, draft: ImportDraft) {
  const response = await client
    .post('/imports')
    .accept('json')
    .json({ draft })
    .withCsrfToken()
    .loginAs(user)
  response.assertStatus(200)
  return response.body().importId as number
}

/** Wait for the worker to finish an import. */
export async function finished(importId: number, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const imp = await Import.findOrFail(importId)
    if (imp.status !== 'importing') return imp
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Import ${importId} did not finish in ${timeoutMs} ms`)
}

/** An Import row as a run leaves it, for tests of what happens around runs. */
export async function makeImportRow(
  user: { id: number },
  moduleId: number,
  values: Partial<Import> = {}
) {
  return Import.create({
    destination: 'new',
    moduleId,
    tableName: 'Suppliers',
    createdTable: false,
    fileName: 'suppliers.xlsx',
    originalFileKey: 'imports/0/original',
    fileSize: 1,
    mode: 'add',
    status: 'importing',
    personSettings: { timeZone: 'Asia/Kolkata', dateOrder: 'dmy', country: 'IN' },
    previewCounts: { added: 0, updated: 0, unchanged: 0, toFix: 0 },
    previewFailingRows: [],
    totalRows: 10,
    createdBy: user.id,
    ...values,
  })
}

/** Import a sheet into a new table through the real pipeline and wait for the worker. */
export async function importSheet(
  client: ApiClient,
  user: User,
  moduleId: number,
  fileName: string,
  contents: Buffer,
  columns: ImportDraft['columns'] = {}
) {
  const uploaded = await upload(client, user, fileName, contents)
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId,
    browser: BROWSER,
    columns,
  }
  return finished(await start(client, user, draft))
}

/** A draft for importing a sheet into an existing table, with my choices. */
export async function existingDraft(
  client: ApiClient,
  user: User,
  moduleId: number,
  tableId: number,
  fileName: string,
  contents: Buffer,
  choices: Partial<ImportDraft> = {}
): Promise<ImportDraft> {
  const uploaded = await upload(client, user, fileName, contents)
  return {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId,
    browser: BROWSER,
    destination: { kind: 'existing', tableId },
    ...choices,
  }
}
