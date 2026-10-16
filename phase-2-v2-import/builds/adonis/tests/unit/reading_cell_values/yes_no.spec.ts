import { test } from '@japa/runner'
import { column, readOne } from '#tests/support/read_cells'

test.group('Reading cell values: Yes/No', () => {
  test('Each Yes/No case')
    .with([
      { cell: true, stored: true },
      { cell: 'Yes', stored: true },
      { cell: 'Y', stored: true },
      { cell: '1', stored: true },
      { cell: 'true', stored: true },
      { cell: 'YES', stored: true },
      { cell: false, stored: false },
      { cell: 'No', stored: false },
      { cell: 'N', stored: false },
      { cell: '0', stored: false },
      { cell: 'false', stored: false },
      { cell: 'n', stored: false },
      { cell: 'maybe', reason: "isn't yes or no" },
    ])
    .run(({ assert }, c) => {
      const result = readOne(column('yes_no'), c.cell)
      if ('reason' in c) {
        assert.deepEqual(result, { fits: false, reason: c.reason })
      } else {
        assert.isTrue(result.fits)
        assert.equal(result.fits && result.stored, c.stored)
      }
    })
})
