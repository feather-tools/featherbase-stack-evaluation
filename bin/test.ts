/*
|--------------------------------------------------------------------------
| Test runner entrypoint
|--------------------------------------------------------------------------
|
| The "test.ts" file is the entrypoint for running tests using Japa.
|
| Either you can run this file directly or use the "test"
| command to run this file and monitor file changes.
|
*/

process.env.NODE_ENV = 'test'

import 'reflect-metadata'
import { rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createThrowawayDatabase, freePort } from '../tests/support/test_database.js'
import { Ignitor, prettyPrintError } from '@adonisjs/core/ignitor'
import { configure, processCLIArgs, run } from '@japa/runner'

/**
 * URL to the application root. AdonisJS need it to resolve
 * paths to file and directories for scaffolding commands
 */
const APP_ROOT = new URL('../', import.meta.url)

/**
 * The importer is used to import files in context of the
 * application.
 */
const IMPORTER = (filePath: string) => {
  if (filePath.startsWith('./') || filePath.startsWith('../')) {
    return import(new URL(filePath, APP_ROOT).href)
  }
  return import(filePath)
}

/**
 * Every run gets its own database (<TEST_DB_PREFIX><random>) and a port the
 * OS chooses, so runs never share state or fight over ports. Both are set
 * before the app reads its environment; the database is dropped at the end.
 */
const testDatabase = await createThrowawayDatabase(new URL('.env', APP_ROOT))
process.env.DB_DATABASE = testDatabase.name
// A test that dies with a transaction open fails the run in seconds, not a minute.
process.env.DB_IDLE_TX_TIMEOUT_MS = '25000'
// Shorter waits in tests: the rules are the same, the suite is faster.
process.env.TABLE_LOCK_TIMEOUT_MS = '1500'
process.env.IMPORT_HEARTBEAT_MS = '1000'
process.env.PORT = String(await freePort())
/** Files too: a run never writes into the app's storage/ (import ids restart per database). */
const driveRoot = fileURLToPath(new URL(`tmp/test-storage/${testDatabase.name}`, APP_ROOT))
process.env.DRIVE_ROOT = driveRoot
const cleanUp = async () => {
  await testDatabase.drop()
  await rm(driveRoot, { recursive: true, force: true })
}
/**
 * Closing the app waits for every database connection to come back. One a
 * dead test never released (an open transaction) never does, so give it
 * 10 s, then drop the database anyway: WITH FORCE ends those connections.
 */
const terminate = async (app: { terminate(): Promise<void> }) => {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<'late'>((resolve) => (timer = setTimeout(() => resolve('late'), 10_000)))
  const result = await Promise.race([app.terminate().then(() => 'closed' as const), late])
  clearTimeout(timer)
  if (result === 'late') {
    console.error('The app did not close in 10 s: a test left a database connection in use.')
    process.exitCode = 1
  }
}

new Ignitor(APP_ROOT, { importer: IMPORTER })
  .tap((app) => {
    app.booting(async () => {
      await import('#start/env')
    })
    app.listen('SIGTERM', async () => {
      await terminate(app)
      await cleanUp()
      process.exit(1)
    })
    app.listenIf(app.managedByPm2, 'SIGINT', () => app.terminate())
  })
  .testRunner()
  .configure(async (app) => {
    const { runnerHooks, ...config } = await import('../tests/bootstrap.js')

    processCLIArgs(process.argv.splice(2))
    configure({
      ...app.rcFile.tests,
      ...config,
      ...{
        setup: runnerHooks.setup,
        teardown: runnerHooks.teardown.concat([() => terminate(app), cleanUp]),
      },
    })
  })
  .run(async () => {
    await run()
    /**
     * When a test file fails to import, Japa reports it and skips the
     * runner's teardown: drop the database here (WITH FORCE ends the app's
     * open connections) and exit with a failure instead of waiting on them.
     */
    if (!testDatabase.dropped) {
      await cleanUp()
      process.exit(process.exitCode || 1)
    }
    // A connection a dead test never released would keep the process alive.
    process.exit(process.exitCode ?? 0)
  })
  .catch(async (error) => {
    prettyPrintError(error)
    await cleanUp()
    process.exit(1)
  })
