import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'

test.group('Reading cell values: Text', () => {
  test('Each Text case')
    .with([
      { type: 'text', cell: '00042', stored: '00042' },
      { type: 'text', cell: '  Acme Traders ', stored: 'Acme Traders' },
      { type: 'text', cell: { t: 'n', v: 42, z: '00000' }, stored: '00042' },
      { type: 'text', cell: 'x'.repeat(300), reason: 'is longer than 255 characters' },
      { type: 'long_text', cell: '  Main road ', stored: '  Main road ' },
      { type: 'long_text', cell: 'Main road\nChennai', stored: 'Main road\nChennai' },
    ] as const)
    .run(({ assert }, c) => {
      const result = readOne(column(c.type), c.cell as any)
      if ('reason' in c) {
        assert.deepEqual(result, { fits: false, reason: c.reason })
      } else {
        assert.isTrue(result.fits)
        assert.equal(result.fits && result.stored, c.stored)
      }
    })

  test("I'm told about trimmed spaces", ({ assert }) => {
    const values = [
      ...Array.from({ length: 12 }, (_, i) => ` Supplier ${i} `),
      ...Array.from({ length: 28 }, (_, i) => `Vendor ${i}`),
    ]
    const { reading } = readColumn(column('text', { name: 'Supplier name' }), values)
    const note = reading.notes.find((n) => n.kind === 'trimmed')
    assert.equal(note?.text, '12 values had spaces around them; trimmed')
    assert.equal(note?.action?.label, 'Keep them')
  })

  test('I keep the spaces', ({ assert }) => {
    const values = [' Acme ', 'Bharat ', 'Kovai']
    const kept = readColumn(column('text', { name: 'Supplier name' }), values, {
      overrides: { keepAsWritten: ['spaces'] },
    })
    assert.deepEqual(
      kept.results.map((r) => r.fits && r.stored),
      [' Acme ', 'Bharat ', 'Kovai']
    )
    const other = readColumn(column('text', { name: 'City' }), [' Chennai '])
    assert.deepEqual(
      other.results.map((r) => r.fits && r.stored),
      ['Chennai']
    )
  })
})
