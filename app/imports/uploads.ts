/**
 * Uploaded files before Import is pressed: kept in Drive under a key the
 * server builds from the signed-in person and a uuid [R12]. The client only
 * ever holds the uuid. Nothing is written to the database for a preview.
 */
import { randomUUID } from 'node:crypto'
import drive from '@adonisjs/drive/services/main'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import { FileTooLarge, UploadNotFound } from './exceptions.js'

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export type UploadInfo = { fileName: string; size: number; contentType: string | null }

export function pendingKey(userId: number, uploadId: string) {
  if (!UUID.test(uploadId)) throw new UploadNotFound()
  return `pending/${userId}/${uploadId}`
}

export async function storeUpload(userId: number, file: MultipartFile) {
  if (file.size > MAX_UPLOAD_BYTES) throw new FileTooLarge()
  const uploadId = randomUUID()
  const key = pendingKey(userId, uploadId)
  const info: UploadInfo = {
    fileName: file.clientName,
    size: file.size,
    contentType: file.headers['content-type'] ?? null,
  }
  await file.moveToDisk(key)
  await drive.use().put(`${key}.json`, JSON.stringify(info))
  return { uploadId, fileName: info.fileName }
}

/** Keep bytes I already have (a past import's file) as a new upload of mine. */
export async function storeBytes(
  userId: number,
  fileName: string,
  bytes: Buffer,
  contentType: string | null
) {
  const uploadId = randomUUID()
  const key = pendingKey(userId, uploadId)
  const info: UploadInfo = { fileName, size: bytes.length, contentType }
  await drive.use().put(key, bytes)
  await drive.use().put(`${key}.json`, JSON.stringify(info))
  return { uploadId }
}

export async function readUpload(userId: number, uploadId: string) {
  const key = pendingKey(userId, uploadId)
  const disk = drive.use()
  if (!(await disk.exists(key))) throw new UploadNotFound()
  const info: UploadInfo = JSON.parse(await disk.get(`${key}.json`))
  const bytes = Buffer.from(await disk.getBytes(key))
  return { key, info, bytes }
}

/**
 * Move the file to its permanent place once Import is pressed. An upload
 * already moved (Import pressed twice) or cleaned away has expired (G3).
 */
export async function keepUpload(userId: number, uploadId: string, importId: number) {
  const key = pendingKey(userId, uploadId)
  const permanent = `imports/${importId}/original`
  const disk = drive.use()
  if (!(await disk.exists(key))) throw new UploadNotFound()
  try {
    await disk.move(key, permanent)
  } catch (error) {
    // Another start moved it between the check and the move.
    if (!(await disk.exists(key))) throw new UploadNotFound()
    throw error
  }
  await disk.delete(`${key}.json`)
  return permanent
}

/** Forget an upload that can't be imported. */
export async function discardUpload(userId: number, uploadId: string) {
  const key = pendingKey(userId, uploadId)
  const disk = drive.use()
  await disk.delete(key)
  await disk.delete(`${key}.json`)
}

/** Uploads never imported are deleted after a day (a scheduled job). */
export async function cleanPendingUploads(olderThanHours = 24) {
  const disk = drive.use()
  const cutoff = Date.now() - olderThanHours * 3600 * 1000
  const { objects } = await disk.listAll('pending', { recursive: true })
  let removed = 0
  for (const entry of objects) {
    if (entry.isDirectory) continue
    const meta = await entry.getMetaData()
    if (meta.lastModified.getTime() < cutoff) {
      await disk.delete(entry.key)
      removed++
    }
  }
  return removed
}
