import type { HttpContext } from '@adonisjs/core/http'
import { readinessChecks } from '#start/health'

export default class HealthChecksController {
  /**
   * GET /health/live: the process is running.
   */
  async live({ response }: HttpContext) {
    return response.ok({ live: true })
  }

  /**
   * GET /health/ready: 200 when the database answers and every migration
   * has run, 503 otherwise. Only each check's name, status and message are
   * shown (no error details).
   */
  async ready({ response }: HttpContext) {
    const report = await readinessChecks.run()
    const checks = report.checks.map(({ name, status, message }) => ({ name, status, message }))
    return response.status(report.isHealthy ? 200 : 503).send({ ready: report.isHealthy, checks })
  }
}
