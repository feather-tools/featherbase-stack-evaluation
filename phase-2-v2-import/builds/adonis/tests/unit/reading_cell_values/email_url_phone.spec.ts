import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'

test.group('Reading cell values: Email, URL and Phone', () => {
  test('Each email, URL and phone case')
    .with([
      { type: 'email' as const, cell: 'a@acme.in', stored: 'a@acme.in' },
      { type: 'email' as const, cell: 'kovai@', reason: "isn't an email address" },
      { type: 'url' as const, cell: 'https://acme.in', stored: 'https://acme.in' },
      { type: 'url' as const, cell: 'acme.in', stored: 'https://acme.in' },
      { type: 'phone' as const, cell: '+91 98000 40001', stored: '+91 98000 40001' },
      { type: 'phone' as const, cell: '044-2345 6789', stored: '+91 44 2345 6789' },
      { type: 'phone' as const, cell: '9800040001', stored: '+91 98000 40001' },
      { type: 'phone' as const, cell: '12', reason: "isn't a phone number" },
    ])
    .run(({ assert }, c) => {
      const result = readOne(column(c.type), c.cell)
      if ('reason' in c) assert.deepEqual(result, { fits: false, reason: c.reason })
      else assert.equal(result.fits && result.stored, c.stored)
    })

  test("I'm told what was completed", ({ assert }) => {
    const links = Array.from({ length: 14 }, (_, i) => `site${i}.in`)
    const urlNotes = readColumn(column('url', { name: 'Website' }), [...links, 'https://kovai.in'])
      .reading.notes
    const linkNote = urlNotes.find((n) => n.kind === 'links_completed')
    assert.equal(linkNote?.text, 'https:// added to 14 links')
    assert.equal(linkNote?.action?.label, 'Keep as written')

    const phones = [
      '044-2345 6789',
      '9800040001',
      '9800040002',
      '022-2345 6789',
      '9800040003',
      '9800040004',
    ]
    const phoneNotes = readColumn(column('phone', { name: 'Phone' }), [
      ...phones,
      '+91 98000 40009',
    ]).reading.notes
    const phoneNote = phoneNotes.find((n) => n.kind === 'phones_tidied')
    assert.equal(phoneNote?.text, '6 phone numbers tidied')
    assert.equal(phoneNote?.action?.label, 'Keep as written')
  })

  test('I keep links as written', ({ assert }) => {
    const { results } = readColumn(column('url'), ['acme.in'], {
      overrides: { keepAsWritten: ['links'] },
    })
    assert.equal(results[0].fits && results[0].stored, 'acme.in')
  })

  test('I see the phone country', ({ assert }) => {
    const { reading } = readColumn(column('phone', { name: 'Phone' }), ['044-2345 6789'])
    const note = reading.notes.find((n) => n.kind === 'phone_country')
    assert.equal(note?.text, 'Phones without a code read as India (+91)')
    assert.equal(note?.action?.label, 'Change')
  })

  test('I change the country', ({ assert }) => {
    const { results } = readColumn(column('phone'), ['044-2345 6789'], {
      overrides: { phoneCountry: 'LK' },
    })
    assert.equal(results[0].fits && results[0].stored, '+94 44 2345 6789')
  })

  test('I keep phone numbers as written', ({ assert }) => {
    const { results } = readColumn(column('phone'), ['044-2345 6789'], {
      overrides: { keepAsWritten: ['phones'] },
    })
    assert.equal(results[0].fits && results[0].stored, '044-2345 6789')
  })
})
