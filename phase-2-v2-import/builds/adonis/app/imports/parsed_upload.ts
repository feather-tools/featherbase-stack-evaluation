/**
 * Parsed uploads, cached in the web process so a changed choice on the
 * review doesn't re-parse the file [R10]: at most 3 entries (config/cache.ts),
 * 15 minutes each. The entry also memoises per-column analysis. A miss only
 * means parsing again.
 */
import app from '@adonisjs/core/services/app'
import cache from '@adonisjs/cache/services/main'
import { openWorkbook, type Workbook } from './workbook.js'
import { readUpload, type UploadInfo } from './uploads.js'

export type ParsedUpload = {
  uploadId: string
  info: UploadInfo
  workbook: Workbook
  /** Memoised results keyed by the inputs that produced them. */
  memo: Map<string, unknown>
}

export async function parsedUpload(userId: number, uploadId: string): Promise<ParsedUpload> {
  try {
    return await cachedParse(userId, uploadId)
  } catch (error: any) {
    // bentocache wraps a factory's error (E_FACTORY_ERROR); ours is its cause.
    throw error?.code === 'E_FACTORY_ERROR' && error.cause ? error.cause : error
  }
}

/** Forget a parsed upload once its file has moved to an import, so a second start finds it gone. */
export async function forgetUpload(userId: number, uploadId: string) {
  await cache.delete({ key: `upload:${userId}:${uploadId}` })
}

function cachedParse(userId: number, uploadId: string): Promise<ParsedUpload> {
  return cache.getOrSet({
    key: `upload:${userId}:${uploadId}`,
    ttl: '15m',
    factory: async () => {
      const { info, bytes } = await readUpload(userId, uploadId)
      const readXls = app.config.get<boolean>('imports.readXls', true)
      return {
        uploadId,
        info,
        workbook: openWorkbook(bytes, info.fileName, { readXls }),
        memo: new Map(),
      }
    },
  })
}
