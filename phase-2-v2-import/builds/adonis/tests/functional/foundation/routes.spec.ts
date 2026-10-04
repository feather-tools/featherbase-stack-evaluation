/**
 * Foundation: route parameters. Every :id is a number, so a malformed id is
 * a 404 and never reaches the database (it was a 500 before the matcher).
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { makeUser } from '#tests/support/people'
import testUtils from '@adonisjs/core/services/test_utils'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'

test.group('Routes', (group) => {
  group.each.setup(resetState)

  test('a malformed id is a 404', async ({ client }) => {
    const siraj = await makeUser('Siraj')
    for (const path of [
      '/imports/abc',
      '/tables/1.5',
      '/modules/x/import',
      '/tables/99999999999',
      '/imports/3000000000',
    ]) {
      const response = await client.get(path).header('accept', 'application/json').loginAs(siraj)
      response.assertStatus(404)
    }
  })

  test('F4: a database error never shows SQL, parameters or paths', async ({ assert }) => {
    const { default: HttpExceptionHandler } = await import('#exceptions/handler')
    const { DatabaseError } = await import('pg')
    const error = Object.assign(
      new DatabaseError(
        'select * from "imports" where "id" = $1 - invalid input syntax',
        0,
        'error'
      ),
      { code: '22P02', routine: 'pg_strtoint32_safe' }
    )
    const req = new IncomingMessage(new Socket())
    req.headers = { accept: 'application/json' }
    req.method = 'GET'
    req.url = '/imports/1'
    const ctx = await testUtils.createHttpContext({ req, res: new ServerResponse(req) })
    await new HttpExceptionHandler().handle(error, ctx)
    const body = JSON.stringify(ctx.response.getBody())
    assert.equal(ctx.response.getStatus(), 500)
    assert.include(body, 'Something went wrong')
    for (const leak of ['select', '$1', 'imports', '/Users/', 'node_modules', 'stack']) {
      assert.notInclude(body, leak)
    }
  })
})

test.group('Test isolation', () => {
  test('tests keep files in their own Drive root, never in the app’s storage/', async ({
    assert,
  }) => {
    const { default: app } = await import('@adonisjs/core/services/app')
    const { default: drive } = await import('@adonisjs/drive/services/main')
    const { existsSync } = await import('node:fs')
    const key = `isolation-probe-${process.pid}`
    await drive.use().put(key, 'probe')
    try {
      assert.isFalse(existsSync(app.makePath('storage', key)), 'a test wrote into storage/')
      assert.isTrue(existsSync(`${process.env.DRIVE_ROOT}/${key}`), 'the test root holds the file')
    } finally {
      await drive.use().delete(key)
    }
  })
})
