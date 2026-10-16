import { test } from '@japa/runner'
import { column, readOne } from '#tests/support/read_cells'
import type { ExcelCell } from '#tests/support/workbook_builder'

test.group('Reading cell values: Formulas', () => {
  test('Each formula case')
    .with<{ cell: ExcelCell; stored?: string; reason?: string }[]>([
      { cell: { t: 'n', v: 240, f: 'B2*2' }, stored: '240' },
      { cell: { t: 'z', f: 'B2*2' }, reason: 'has no saved value' },
      { cell: { t: 'e', w: '#N/A' }, reason: 'is an Excel error' },
    ])
    .run(({ assert }, c) => {
      const result = readOne(column('whole_number'), c.cell)
      if (c.reason) assert.deepEqual(result, { fits: false, reason: c.reason })
      else assert.equal(result.fits && result.stored, c.stored)
    })
})
