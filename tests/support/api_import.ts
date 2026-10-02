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
    .withCsrfToken()
    .loginAs(user)
  return response
}

export async function review(client: ApiClient, user: User, draft: ImportDraft, step: ReviewStep) {
  const response = await client
    .post('/imports/review')
    .json({ step, draft })
    .withCsrfToken()
    .loginAs(user)
  response.assertStatus(200)
  return response.body() as Review
}

export async function start(client: ApiClient, user: User, draft: ImportDraft) {
  const response = await client.post('/imports').json({ draft }).withCsrfToken().loginAs(user)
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
