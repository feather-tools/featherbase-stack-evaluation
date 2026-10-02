import { test } from '@japa/runner'
import { column, readColumn } from '#tests/support/read_cells'

test.group('Reading cell values: Dates written as text', () => {
  test('Each text-date case')
    .with([
      { dates: ['11/02/2021', '25/12/2020'], stored: '2021-02-11' },
      { dates: ['11/02/2021', '12/25/2020'], stored: '2021-11-02' },
      { dates: ['11/02/2021', '03/04/2021'], stored: '2021-02-11' }, // my own order: day/month
      {
        dates: ['11/02/2021', '25/12/2020', '26/12/2020', '12/25/2020'],
        stored: '2021-02-11',
        misfit: { index: 3, reason: "isn't a date in day/month order" },
      },
    ])
    .run(({ assert }, c) => {
      const { results } = readColumn(column('date'), c.dates)
      assert.deepEqual(results[0], { fits: true, stored: c.stored, shown: formatDmy(c.stored) })
      if (c.misfit)
        assert.deepEqual(results[c.misfit.index], { fits: false, reason: c.misfit.reason })
      else assert.isTrue(results.every((r) => r.fits))
    })

  test('I see the order', ({ assert }) => {
    const { reading } = readColumn(column('date', { name: 'Since' }), ['11/02/2021', '25/12/2020'])
    const note = reading.notes.find((n) => n.kind === 'date_order')
    assert.include(note?.text ?? '', 'day/month')
    assert.equal(note?.action?.label, 'Change')
  })

  test('I change the order', ({ assert }) => {
    const { results } = readColumn(column('date'), ['11/02/2021', '25/12/2020'], {
      overrides: { dateOrder: 'mdy' },
    })
    assert.equal(results[0].fits && results[0].stored, '2021-11-02')
    assert.deepEqual(results[1], { fits: false, reason: "isn't a date in month/day order" })
  })
})

function formatDmy(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}
