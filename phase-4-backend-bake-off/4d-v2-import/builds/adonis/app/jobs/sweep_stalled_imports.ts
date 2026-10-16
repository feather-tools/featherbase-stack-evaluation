import { Job } from '@adonisjs/queue'
import type { JobOptions } from '@adonisjs/queue/types'
import { sweepStalledImports } from '#imports/sweep'

/** Every minute: imports whose worker is gone become Interrupted [R1d]. */
export default class SweepStalledImports extends Job<Record<string, never>> {
  static options: JobOptions = { queue: 'default', maxRetries: 0 }

  async execute() {
    await sweepStalledImports()
  }
}
