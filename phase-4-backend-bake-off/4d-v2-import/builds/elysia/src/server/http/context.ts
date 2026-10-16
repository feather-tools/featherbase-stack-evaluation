import type { PgBoss } from 'pg-boss'
import type { Auth } from '../auth/auth'
import type { Db } from '../db/client'
import type { ImportFaults } from '../imports'

/** What every feature's routes are built with. */
export type AppDeps = { db: Db; auth: Auth; boss: PgBoss; faults: ImportFaults }

/** The browser's own settings, used when the profile has none (design.md §2.4). */
export const hintsOf = (headers: Record<string, string | undefined>) => ({
  timeZone: headers['x-time-zone'] ?? null,
  locale: headers['accept-language'] ?? null,
})
