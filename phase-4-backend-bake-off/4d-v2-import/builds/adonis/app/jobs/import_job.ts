import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import { ImportRunner } from '#imports/runner'
import { ImportStopped } from '#imports/exceptions'
import { markInterrupted, UNEXPECTED_FAILURE } from '#imports/status'

/**
 * Runs one import in the worker. Never retried: a failed run is Interrupted,
 * and people choose "Run again" (design.md §5).
 */
export default class ImportJob extends Job<{ importId: number; attempt?: number }> {
  static options: JobOptions = { queue: 'default', maxRetries: 0 }

  async execute() {
    const runner = await app.container.make(ImportRunner)
    await runner.run(this.payload.importId, this.payload.attempt ?? 1)
  }

  async failed(error: Error & { importMarked?: boolean }) {
    if (!(error instanceof ImportStopped)) {
      logger.error({ err: error, importId: this.payload.importId }, 'Import failed')
    }
    // The runner marks its own attempt; anything that failed before it could is marked here.
    if (error.importMarked) return
    await markInterrupted(
      this.payload.importId,
      error instanceof ImportStopped ? error.message : UNEXPECTED_FAILURE,
      this.payload.attempt ?? 1
    )
  }
}
