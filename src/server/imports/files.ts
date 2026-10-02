// Original files, stored in Postgres (design.md §8). A staged upload becomes kept when an
// import starts. Parsed workbooks are cached briefly for the wizard; the job never relies on it.
import { and, eq, lt, sql } from 'drizzle-orm'
import type { Executor } from '../db/client'
import { storedFiles } from '../db/schema'
import { openWorkbook, type Workbook } from '../spreadsheet'

import { NotFound } from '../errors'

export async function storeUpload(db: Executor, file: File, uploadedBy: string) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  const [row] = await db.insert(storedFiles).values({
    name: file.name, mime: file.type || 'application/octet-stream', size: bytes.length, sha256, bytes, uploadedBy,
  }).returning({ id: storedFiles.id })
  return { fileId: row.id, name: file.name, bytes }
}

export async function loadFile(db: Executor, fileId: number, opts: { uploadedBy?: string } = {}) {
  const where = opts.uploadedBy ? and(eq(storedFiles.id, fileId), eq(storedFiles.uploadedBy, opts.uploadedBy)) : eq(storedFiles.id, fileId)
  const [f] = await db.select().from(storedFiles).where(where)
  if (!f) throw new NotFound() // a staged file belongs to its uploader: someone else's is not found
  return f
}

const cache = new Map<number, Workbook>()

/**
 * Parse a stored file, keeping the last few for the wizard's repeated plan calls. Throws FileRefused.
 * The job asks for `fresh`, so it always reads the stored bytes (design.md §3).
 */
export async function workbookOf(db: Executor, fileId: number, uploadedBy: string, opts: { fresh?: boolean } = {}): Promise<{ name: string; workbook: Workbook }> {
  const f = await loadFile(db, fileId, { uploadedBy })
  if (opts.fresh) return { name: f.name, workbook: openWorkbook({ name: f.name, bytes: f.bytes }) }
  let wb = cache.get(fileId)
  if (wb) {
    cache.delete(fileId) // least recently used goes first
    cache.set(fileId, wb)
  } else {
    wb = openWorkbook({ name: f.name, bytes: f.bytes })
    cache.set(fileId, wb)
    while (cache.size > 3) cache.delete(cache.keys().next().value!)
  }
  return { name: f.name, workbook: wb }
}

/** Staged uploads that never became an import are removed after 24 hours (design.md §8). */
export async function deleteStaleUploads(db: Executor) {
  const gone = await db.delete(storedFiles)
    .where(and(eq(storedFiles.kept, false), lt(storedFiles.uploadedAt, sql`now() - interval '24 hours'`)))
    .returning({ id: storedFiles.id })
  for (const g of gone) cache.delete(g.id)
  return gone.length
}

export function forget(fileId: number) {
  cache.delete(fileId)
}
