/**
 * Review the columns of a new table (tasks.md 3.4).
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { makeTable } from '#tests/support/tables'
import { startWorker, stopWorker } from '#tests/support/worker'
import { BROWSER, finished, review, start, upload } from '#tests/support/api_import'
import { buildSheet, type ExcelCell } from '#tests/support/workbook_builder'
import type { ColumnOverride } from '#shared/review'

/** 40 suppliers: Supplier name (2 blank), Code (SUP-007 twice), Rating (n/a twice), Notes, Supplier. */
function sheet(): ExcelCell[][] {
  const rows: ExcelCell[][] = [['Supplier name', 'Code', 'Rating', 'Notes', 'Supplier']]
  for (let row = 2; row <= 41; row++) {
    rows.push([
      row === 5 || row === 9 ? null : `Supplier ${row}`,
      row === 8 || row === 20 ? 'SUP-007' : `V-${String(row).padStart(3, '0')}`,
      row === 17 || row === 31 ? 'n/a' : (row % 5) + 1,
      `Note ${row}`,
      row % 2 ? 'Acme Traders' : 'bharat metals',
    ])
  }
  return rows
}

async function setUp(client: any) {
  const siraj = await makeUser('Siraj')
  const purchasing = await makeModule('Purchasing')
  await letCreateTables(siraj, purchasing)
  const uploaded = await upload(client, siraj, 'vendors.xlsx', buildSheet(sheet()))
  const draft = {
    uploadId: uploaded.body().uploadId,
    revision: 1,
    moduleId: purchasing.id,
    browser: BROWSER,
  }
  return { siraj, purchasing, draft }
}

const withColumns = (draft: any, columns: Record<string, ColumnOverride>) => ({ ...draft, columns })
const card = (reviewed: any, header: string) =>
  reviewed.columns.find((c: any) => c.header === header)

test.group('Review the columns of a new table', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('I rename a column', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    const choices = withColumns(draft, { '1': { name: 'Name', required: false } })
    const imp = await finished(
      await start(client, siraj, {
        ...choices,
        columns: { ...choices.columns, '3': { type: 'text' } },
      })
    )
    const names = await db
      .from('data_columns')
      .where('table_id', imp.tableId!)
      .orderBy('position')
      .select('name')
    assert.equal(names[0].name, 'Name')
  })

  test('I change a type', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    assert.equal(
      card(await review(client, siraj, draft, 'columns'), 'Rating').fit,
      "2 of 40 don't fit"
    )
    const changed = await review(
      client,
      siraj,
      withColumns(draft, { '3': { type: 'text' } }),
      'columns'
    )
    assert.equal(card(changed, 'Rating').fit, 'all 40 fit')
  })

  test('I skip a column', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    const imp = await finished(
      await start(client, siraj, withColumns(draft, { '3': { type: 'text' }, '4': { skip: true } }))
    )
    assert.equal(imp.status, 'done')
    const created = await db.from('data_columns').where('table_id', imp.tableId!)
    const names = created.map((c) => c.name)
    assert.notInclude(names, 'Notes')
    const records = await db.from(`data.t_${imp.tableId}`)
    assert.isFalse(records.some((r) => Object.values(r).some((v) => String(v).startsWith('Note '))))
  })

  test('I make a column required', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    const reviewed = await review(
      client,
      siraj,
      withColumns(draft, { '1': { required: true } }),
      'columns'
    )
    assert.include(card(reviewed, 'Supplier name').counts, '2 blank in a required column')
  })

  test('I make a column the key', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    const reviewed = await review(
      client,
      siraj,
      withColumns(draft, { '2': { key: true } }),
      'columns'
    )
    assert.include(card(reviewed, 'Code').counts, '1 repeated key')
  })

  test('I make a column a link', async ({ client, assert }) => {
    const { siraj, purchasing, draft } = await setUp(client)
    const { table: suppliers } = await makeTable(
      purchasing,
      'Suppliers',
      siraj,
      [{ name: 'Name', type: 'text' }],
      [{ Name: 'Acme Traders' }]
    )
    const before = await review(client, siraj, draft, 'columns')
    assert.equal(card(before, 'Supplier').fit, 'all 40 fit')
    const linked = await review(
      client,
      siraj,
      withColumns(draft, { '5': { type: 'link', linkTableId: suppliers.id } }),
      'columns'
    )
    const supplier = card(linked, 'Supplier')
    assert.equal(supplier.type, 'link')
    assert.equal(supplier.fit, "20 of 40 don't fit")
    assert.equal(supplier.misfits[0], 'Row 2: bharat metals')
  })

  test('F3: required, unique and key are enforced, with a real unique index', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const rows: ExcelCell[][] = [
      ['Name', 'Code', 'City'],
      ['Acme', 'A1', 'Chennai'],
      ['Bharat', 'a 1', 'Mumbai'],
      [null, 'B2', null],
      ['Kovai', 'C3', 'Pune'],
    ]
    const uploaded = await upload(client, siraj, 'f3.xlsx', buildSheet(rows))
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
      columns: { '2': { key: true }, '3': { required: true } },
    }
    const reviewed = await review(client, siraj, draft, 'preview')
    assert.include(card(reviewed, 'Code').counts, '1 repeated key')
    assert.include(card(reviewed, 'City').counts, '1 blank in a required column')
    assert.equal(reviewed.preview!.added, 2)
    assert.equal(reviewed.preview!.toFix, 2)

    // A file whose keys are all different imports, and the key gets a unique index.
    const clean = await upload(client, siraj, 'clean.xlsx', buildSheet([rows[0], rows[1], rows[4]]))
    const cleanDraft = {
      ...draft,
      uploadId: clean.body().uploadId,
      columns: { '2': { key: true } },
    }
    const imp = await finished(await start(client, siraj, cleanDraft))
    assert.equal(imp.status, 'done')
    const indexes = await db.rawQuery(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = 'data' AND tablename = ? AND indexdef LIKE '%UNIQUE%' AND indexname LIKE '%_unique'`,
      [`t_${imp.tableId}`]
    )
    assert.lengthOf(indexes.rows, 1)
    assert.include(indexes.rows[0].indexdef, 'regexp_replace')
  })

  test('F5: a header longer than 100 characters is caught by the review', async ({
    client,
    assert,
  }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    const long =
      'Supplier name as written in the purchase ledger of the year, including branch and region notes, too'.padEnd(
        120,
        'x'
      )
    const uploaded = await upload(
      client,
      siraj,
      'long.xlsx',
      buildSheet([
        [long, 'Code'],
        ['Acme', 'A1'],
      ])
    )
    const draft = {
      uploadId: uploaded.body().uploadId,
      revision: 1,
      moduleId: purchasing.id,
      browser: BROWSER,
    }
    const reviewed = await review(client, siraj, draft, 'columns')
    assert.include(
      reviewed.blockers,
      `The column name “${long.slice(0, 40)}…” is longer than 100 characters. Rename it.`
    )
    const started = await client.post('/imports').json({ draft }).withCsrfToken().loginAs(siraj)
    started.assertStatus(422)
    const renamed = await review(
      client,
      siraj,
      { ...draft, columns: { '1': { name: 'Name' } } },
      'columns'
    )
    assert.deepEqual(renamed.blockers, [])
  })

  test('F5: a rename that clashes with another column gets " (2)"', async ({ client, assert }) => {
    const { siraj, draft } = await setUp(client)
    const clash = {
      '2': { name: 'Supplier name' },
      '1': { required: false },
      '3': { type: 'text' as const },
    }
    const reviewed = await review(client, siraj, withColumns(draft, clash), 'columns')
    assert.equal(card(reviewed, 'Code').name, 'Supplier name (2)')
    assert.deepEqual(reviewed.blockers, [])
    const imp = await finished(await start(client, siraj, withColumns(draft, clash)))
    assert.equal(imp.status, 'done')
    const made = await db.from('data_columns').where('table_id', imp.tableId!).orderBy('position')
    const names = made.map((c) => c.name)
    assert.deepEqual(names.slice(0, 2), ['Supplier name', 'Supplier name (2)'])
  })
})
