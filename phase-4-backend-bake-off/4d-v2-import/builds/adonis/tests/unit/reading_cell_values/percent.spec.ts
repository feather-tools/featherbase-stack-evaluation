import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'
import type { ExcelCell } from '#tests/support/workbook_builder'

test.group('Reading cell values: Percent', () => {
  test('Each Percent case')
    .with<{ cell: ExcelCell; stored?: string; shown?: string; reason?: string }[]>([
      { cell: { t: 'n', v: 0.125, z: '0.0%' }, stored: '12.5', shown: '12.5%' },
      { cell: { t: 'n', v: 0.125, z: '0.00%' }, stored: '12.5', shown: '12.50%' },
      { cell: { t: 'n', v: 0.125, z: '0%' }, stored: '12.5', shown: '13%' },
      { cell: 12.5, stored: '12.5', shown: '12.5%' },
      { cell: '12.5%', stored: '12.5', shown: '12.5%' },
      { cell: 'n/a', reason: "isn't a percentage" },
    ])
    .run(({ assert }, c) => {
      const result = readOne(column('percent'), c.cell)
      if (c.reason) assert.deepEqual(result, { fits: false, reason: c.reason })
      else assert.deepEqual(result, { fits: true, stored: c.stored!, shown: c.shown! })
    })

  test('I see how plain numbers were read', ({ assert }) => {
    const { reading } = readColumn(column('percent', { name: 'Discount' }), [12.5, 10, 7.5])
    const note = reading.notes.find((n) => n.kind === 'percent_reading')
    assert.equal(note?.text, 'Plain numbers read as percentages (12.5 = 12.5%)')
    assert.equal(note?.action?.label, 'Read as fractions')
  })

  test('I read them as fractions', ({ assert }) => {
    const { results } = readColumn(column('percent', { name: 'Discount' }), [0.125], {
      overrides: { percentReading: 'fractions' },
    })
    assert.deepEqual(results[0], { fits: true, stored: '12.5', shown: '12.5%' })
  })
})
