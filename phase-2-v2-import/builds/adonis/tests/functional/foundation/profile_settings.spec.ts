/**
 * Foundation, not a scenario of this change: my profile settings (time zone,
 * date order, country), which the import reads instead of my browser's
 * (proposal: "falling back to the browser's").
 */
import { test } from '@japa/runner'
import User from '#models/user'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { BROWSER, review, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

test.group('Profile settings', (group) => {
  group.each.setup(resetState)

  test('my settings are saved and replace my browser’s when reading a file', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)

    const saved = await client
      .put('/settings/profile')
      .json({ timeZone: 'Asia/Kolkata', dateOrder: 'dmy', country: 'IN' })
      .withCsrfToken()
      .loginAs(siraj)
    saved.assertRedirectsTo('/settings/profile')
    await siraj.refresh()
    assert.deepEqual(
      [siraj.timeZone, siraj.dateOrder, siraj.country],
      ['Asia/Kolkata', 'dmy', 'IN']
    )

    const file = buildSheet([
      ['Name', 'Phone'],
      ['Acme', '044-2345 6789'],
      ['Bharat', '044-2345 6790'],
    ])
    const uploaded = await upload(client, siraj, 'phones.xlsx', file)
    const britishBrowser = { timeZone: 'Europe/London', locale: 'en-GB' }
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: britishBrowser,
    }
    const reviewed = await review(client, siraj, draft, 'columns')
    const columns = reviewed.columns!
    const phone = columns.find((c) => c.header === 'Phone')!
    assert.include(
      phone.notes.map((n) => n.text),
      'Phones without a code read as India (+91)'
    )
  })

  test('blank settings fall back to my browser’s', async ({ client, assert }) => {
    const sam = await makeUser('Sam')
    sam.merge({ timeZone: 'Asia/Kolkata', dateOrder: 'mdy', country: 'IN' })
    await sam.save()
    await client
      .put('/settings/profile')
      .json({ timeZone: '', dateOrder: '', country: '' })
      .withCsrfToken()
      .loginAs(sam)
    const fresh = await User.findOrFail(sam.id)
    assert.deepEqual([fresh.timeZone, fresh.dateOrder, fresh.country], [null, null, null])
  })

  test('F9: an old time zone name is saved by its current name', async ({ client, assert }) => {
    const sam = await makeUser('Sam')
    await client
      .put('/settings/profile')
      .json({ timeZone: 'Asia/Calcutta', dateOrder: '', country: '' })
      .withCsrfToken()
      .loginAs(sam)
    await sam.refresh()
    assert.equal(sam.timeZone, 'Asia/Kolkata')
  })

  test('F9: an unknown module is a 404, not the first module', async ({ client }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(
      client,
      siraj,
      'phones.xlsx',
      buildSheet([
        ['Name', 'Code'],
        ['Acme', 'A1'],
      ])
    )
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: 999999,
      browser: BROWSER,
    }
    const response = await client
      .post('/imports/review')
      .json({ step: 'destination', draft })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(404)
  })
})
