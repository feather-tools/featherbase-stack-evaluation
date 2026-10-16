import db from '@adonisjs/lucid/services/db'
import { HealthChecks } from '@adonisjs/core/health'
import { DbCheck } from '@adonisjs/lucid/database'
import { MigrationsCheck } from '#health/migrations_check'

/**
 * Readiness (change 04): the database answers and is fully migrated.
 */
export const readinessChecks = new HealthChecks().register([
  new DbCheck(db.connection()),
  new MigrationsCheck(),
])
