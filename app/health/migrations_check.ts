import { readdir } from 'node:fs/promises'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { BaseCheck, Result } from '@adonisjs/core/health'
import type { HealthCheckResult } from '@adonisjs/core/types/health'

/**
 * Ready only when every migration on disk has run, so a load balancer never
 * sends people to an app whose tables are older than its code. Read-only:
 * it compares the migration files with Lucid's adonis_schema table (Lucid's
 * own getList() would create that table if it were missing).
 */
export class MigrationsCheck extends BaseCheck {
  name = 'Migrations'

  async run(): Promise<HealthCheckResult> {
    const directory = app.migrationsPath()
    const entries = await readdir(directory)
    const files = entries
      .filter((file) => /\.(js|ts)$/.test(file) && !file.endsWith('.d.ts'))
      .map((file) => `database/migrations/${file.replace(/\.(js|ts)$/, '')}`)

    let ran: string[]
    try {
      const rows = await db.from('adonis_schema').select('name')
      ran = rows.map((row: { name: string }) => row.name)
    } catch {
      return Result.failed('Could not read which migrations have run')
    }

    const pending = files.filter((name) => !ran.includes(name))
    return pending.length === 0
      ? Result.ok('Every migration has run')
      : Result.failed(`${pending.length} migration(s) have not run`)
  }
}
