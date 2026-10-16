import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import { cleanPendingUploads } from '#imports/uploads'

/** Daily: uploads never imported are deleted after a day. */
export default class CleanPendingUploads extends Job<Record<string, never>> {
  static options: JobOptions = { queue: 'default', maxRetries: 0 }

  async execute() {
    await cleanPendingUploads()
  }
}
