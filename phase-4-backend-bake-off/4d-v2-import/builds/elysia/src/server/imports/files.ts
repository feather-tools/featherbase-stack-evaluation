// Original files, stored in Postgres (design.md §8). A staged upload becomes kept when an
// import starts. Parsed workbooks are cached briefly for the wizard; the job never relies on it.
import { and, eq, lt, sql } from 'drizzle-orm'
import type { Executor } from '../db/client'
import { storedFiles } from '../db/schema'
import { openWorkbook, type Workbook } from '../spreadsheet'

import { NotFound } from '../errors'

export async function storeUpload(db: Executor, file: File, uploadedBy: string, parsed?: Workbook) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const sha256 = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
  const [row] = await db.insert(storedFiles).values({
    name: file.name, mime: file.type || 'application/octet-stream', size: bytes.length, sha256, bytes, uploadedBy,
  }).returning({ id: storedFiles.id })
  // the upload already parsed the file: keep it for the wizard's first plan
  if (parsed) remember(row.id, parsed)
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
  const cached = opts.fresh ? undefined : cache.get(fileId)
  if (cached) {
    // the file's bytes are only fetched to parse it: a cache hit checks who uploaded it and its name
    const [f] = await db.select({ name: storedFiles.name }).from(storedFiles)
      .where(and(eq(storedFiles.id, fileId), eq(storedFiles.uploadedBy, uploadedBy)))
    if (!f) throw new NotFound()
    remember(fileId, cached) // least recently used goes first
    return { name: f.name, workbook: cached }
  }
  const f = await loadFile(db, fileId, { uploadedBy })
  const wb = openWorkbook({ name: f.name, bytes: f.bytes })
  if (!opts.fresh) remember(fileId, wb)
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

function remember(fileId: number, wb: Workbook) {
  cache.delete(fileId)
  cache.set(fileId, wb)
  while (cache.size > 3) cache.delete(cache.keys().next().value!)
}

export function forget(fileId: number) {
  cache.delete(fileId)
}
