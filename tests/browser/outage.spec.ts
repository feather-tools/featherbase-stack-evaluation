import { test } from '@japa/runner'
import { freePort } from '#tests/support/free_port'
import { ServerProcess } from '#tests/support/server_process'
import { UpgradeDatabase } from '#tests/support/upgrade_database'
import { startDatabase, stopDatabase } from '#tests/support/outage'

/**
 * Change 04, "An unavailable database is never hidden", for pages: a page
 * loaded while the database is down says so and offers a way to try again.
 * The app runs as its own process on a throwaway database of its own, made
 * unavailable and available again (tests/support/outage.ts); the browser
 * talks to that process.
 */
test.group('An unavailable database is never hidden', (group) => {
  let database: UpgradeDatabase
  let server: ServerProcess

  group.each.setup(async () => {
    database = await UpgradeDatabase.create('outage_page')
    await database.migrate()
    /**
     * DEV_MODE makes the process serve the browser code through Vite, as
     * `node ace serve` does (the test process's own server gets this from
     * the test environment).
     */
    server = new ServerProcess(await freePort(), {
      DATABASE_URL: database.url,
      DEV_MODE: 'true',
    })
    await server.start()
    return async () => {
      await server.stop()
      await startDatabase(database.name)
      await database.destroy()
    }
  })

  test('The database goes away and returns: a page loaded meanwhile says the database is unavailable, and "Try again" shows my list once it is back', async ({
    browser,
    assert,
  }) => {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(`${server.url}/signup`)
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill('me@example.com')
    await page.getByLabel('Password', { exact: true }).fill('correct horse battery')
    await page.getByRole('button', { name: 'Sign up', exact: true }).click()
    await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill('Buy milk')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('list', { name: 'Todos' }).getByText('Buy milk', { exact: true }).waitFor()

    await stopDatabase(database.name)
    const response = await page.goto(`${server.url}/?filter=open`)

    assert.equal(response?.status(), 503)
    const heading = page.getByRole('heading', { level: 1 })
    assert.equal(
      await heading.innerText(),
      "The database is unavailable.\nThis page can't be shown until it is back."
    )
    assert.equal(await page.getByText('Something broke.').count(), 0)
    const retry = page.getByRole('link', { name: 'Try again', exact: true })
    assert.equal(await retry.getAttribute('href'), '/?filter=open')

    await startDatabase(database.name)
    await retry.click()

    await page.getByRole('list', { name: 'Todos' }).getByText('Buy milk', { exact: true }).waitFor()
    assert.equal(new URL(page.url()).search, '?filter=open')
    await context.close()
  }).timeout(120_000)
})
