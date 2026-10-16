/**
 * Requests the UI never sends are refused with a message, never a 500 that
 * shows the code (G3, G5 of checkpoint 2).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, importSheet, upload } from '#tests/support/api_import'
import { buildSheet } from '#tests/support/workbook_builder'

test.group('Refused cleanly', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test("G3: Make Long text on a column that isn't Text is refused", async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    const { table, shape } = await makeTable(purchasing, 'Suppliers', siraj, [
      { name: 'Rating', type: 'whole_number' },
    ])
    const response = await client
      .post(`/tables/${table.id}/rows-to-fix/fix`)
      .accept('json')
      .json({ kind: 'make_long_text', columnId: shape.columns[0].id })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(422)
    assert.equal(response.body().message, 'Only a Text column can become Long text.')
    assert.notProperty(response.body(), 'frames')
  })

  test('G3: starting the same upload twice is refused', async ({ client, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const uploaded = await upload(client, siraj, 'suppliers.xlsx', buildSheet([['Name'], ['Acme']]))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const send = () =>
      client.post('/imports').accept('json').json({ draft }).withCsrfToken().loginAs(siraj)
    const first = await send()
    first.assertStatus(200)
    await finished(first.body().importId)
    const second = await send()
    second.assertStatus(404)
    assert.equal(second.body().message, 'This upload has expired. Upload the file again.')
    const imports = await db.from('imports').count('* as n')
    assert.equal(Number(imports[0].n), 1)
  })

  test('G5: Fill all with… needs a value', async ({ client, assert }) => {
    const { siraj, imp, name } = await blankNames(client)
    const response = await client
      .post(`/tables/${imp.tableId}/rows-to-fix/fix`)
      .accept('json')
      .json({ kind: 'fill', columnId: name.id })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(422)
    const rows = await db.from('rows_to_fix').where('import_id', imp.id)
    assert.deepEqual(
      rows.map((r) => [r.version, r.current_cells[name.id]]),
      [[1, { kind: 'blank' }]]
    )
  })

  test("G5: a row edit naming a column the table doesn't have is refused", async ({
    client,
    assert,
  }) => {
    const { siraj, imp } = await blankNames(client)
    const [row] = await db.from('rows_to_fix').where('import_id', imp.id)
    const response = await client
      .patch(`/rows-to-fix/${row.id}`)
      .accept('json')
      .json({ cells: { 99999: 'zzz' }, version: row.version })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(422)
    assert.equal(response.body().message, 'That column is not in this table.')
    const stored = await db.from('rows_to_fix').where('id', row.id).first()
    assert.equal(stored.version, 1)
    assert.notProperty(stored.current_cells, '99999')
  })

  test('G5: an unknown currency or phone country is refused', async ({ client, assert }) => {
    const { siraj, draft } = await aDraft(client)
    for (const columns of [{ 1: { currency: 'XXX' } }, { 1: { phoneCountry: 'ZZ' } }]) {
      const response = await client
        .post('/imports/review')
        .accept('json')
        .json({ step: 'columns', draft: { ...draft, columns } })
        .withCsrfToken()
        .loginAs(siraj)
      response.assertStatus(422)
    }
    const known = await client
      .post('/imports/review')
      .accept('json')
      .json({
        step: 'columns',
        draft: { ...draft, columns: { 1: { currency: 'USD', phoneCountry: 'LK' } } },
      })
      .withCsrfToken()
      .loginAs(siraj)
    known.assertStatus(200)
    assert.equal(known.body().revision, 1)
  })

  test('G5: a new table in a module that does not exist is a 404', async ({ client }) => {
    const { siraj, draft } = await aDraft(client)
    const response = await client
      .post('/imports/review')
      .accept('json')
      .json({
        step: 'destination',
        draft: { ...draft, destination: { kind: 'new', moduleId: 999 } },
      })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(404)
  })

  test('G5: a header row past the end of the sheet says so', async ({ client, assert }) => {
    const { siraj, draft } = await aDraft(client)
    const response = await client
      .post('/imports/review')
      .accept('json')
      .json({ step: 'header', draft: { ...draft, headerRow: 99999 } })
      .withCsrfToken()
      .loginAs(siraj)
    response.assertStatus(200)
    assert.include(response.body().blockers, 'The sheet has no row 99999; its last row is 3.')
  })
})

async function aDraft(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(
    client,
    siraj,
    'suppliers.xlsx',
    buildSheet([
      ['Name', 'Phone'],
      ['Acme', '044-2345 6789'],
      ['Kovai', '+91 98000 40001'],
    ])
  )
  return {
    siraj,
    draft: {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    },
  }
}

/** An import with one waiting row: Supplier name is required and blank on row 3. */
async function blankNames(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const imp = await importSheet(
    client,
    siraj,
    purchasing.id,
    'suppliers.xlsx',
    buildSheet([
      ['Supplier name', 'Code'],
      ['Acme', 'A-1'],
      [null, 'A-2'],
    ]),
    { 1: { required: true } }
  )
  const name = await db
    .from('data_columns')
    .where({ table_id: imp.tableId!, name: 'Supplier name' })
    .first()
  return { siraj, imp, name }
}
