import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { MigrationRunner } from '@adonisjs/lucid/migration'
import type { PostgreConfig } from '@adonisjs/lucid/types/database'
import { createExtraDatabase } from '#tests/support/test_database'

/**
 * A throwaway database for upgrade tests, migrated with the app's own
 * migrations through Lucid's MigrationRunner on a connection of its own.
 * `rollBackTo(name)` returns it to the state before that migration, so a
 * test can fill it the way an earlier version of the app did and then
 * upgrade it with `migrate()`, exactly as `node ace migration:run` would.
 */
export class UpgradeDatabase {
  static readonly connectionName = 'upgrade'

  private constructor(
    readonly url: string,
    readonly name: string,
    private dropDatabase: () => Promise<void>
  ) {}

  static async create(label = 'upgrade') {
    const { url, drop } = await createExtraDatabase(label)
    const pg = db.manager.get('pg')!.config as PostgreConfig
    db.manager.add(this.connectionName, {
      ...pg,
      connection: { connectionString: url },
      schemaGeneration: { enabled: false },
      debug: false,
    })
    return new UpgradeDatabase(url, new URL(url).pathname.slice(1), drop)
  }

  get connection() {
    return db.connection(UpgradeDatabase.connectionName)
  }

  /**
   * Runs every pending migration; returns the names it ran.
   */
  async migrate() {
    return this.#run(new MigrationRunner(db, app, this.#options('up')))
  }

  /**
   * Rolls back `name` and every migration after it.
   */
  async rollBackTo(name: string) {
    const list = await new MigrationRunner(db, app, this.#options('up')).getList()
    const step = list.filter((m) => m.status === 'migrated' && m.name.split('/').pop()! >= name)
    return this.#run(new MigrationRunner(db, app, { ...this.#options('down'), step: step.length }))
  }

  async destroy() {
    await db.manager.close(UpgradeDatabase.connectionName, true)
    await this.dropDatabase()
  }

  #options(direction: 'up' | 'down') {
    return { direction, connectionName: UpgradeDatabase.connectionName, dryRun: false } as const
  }

  async #run(runner: MigrationRunner) {
    await runner.run()
    if (runner.error) throw runner.error
    return Object.keys(runner.migratedFiles)
  }
}
