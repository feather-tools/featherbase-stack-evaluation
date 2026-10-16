/**
 * F9: what the review says about values that have nothing to show.
 */
import { test } from '@japa/runner'
import { leftOutText } from '#imports/importer'
import { cellsOf, INDIA } from '#tests/support/read_cells'
import { planColumns, reviewColumn } from '#imports/column_planner'
import { canonicalTimeZone } from '#shared/person'

test.group('Review text', () => {
  test('F9: a formula with no saved value says so in the misfit list and the samples', ({
    assert,
  }) => {
    const cells = cellsOf([{ t: 'z', f: 'A1*2' }, 4, 5])
    const data = cells.map((cell, i) => ({ rowNumber: i + 2, cells: [cell] }))
    const [planned] = planColumns({
      upload: { memo: new Map() },
      rowsKey: 'k',
      data,
      names: ['Total'],
      overrides: { '1': { type: 'whole_number' } },
      me: INDIA,
    })
    const review = reviewColumn(planned, data, INDIA)
    assert.deepEqual(review.misfits, ['Row 2: (no saved value)'])
    assert.deepEqual(review.samples, ['(no saved value)', '4', '5'])
  })

  test('F9: time zones are kept by their current names', ({ assert }) => {
    assert.equal(canonicalTimeZone('Asia/Calcutta'), 'Asia/Kolkata')
    assert.equal(canonicalTimeZone('Asia/Kolkata'), 'Asia/Kolkata')
    assert.equal(canonicalTimeZone('Europe/Kiev'), 'Europe/Kyiv')
    assert.equal(canonicalTimeZone('UTC'), 'UTC')
  })

  test('Each left-out case')
    .with([
      { aboveHeader: 1, emptyRows: 0, wording: 'Row 1 above the header is not imported' },
      { aboveHeader: 0, emptyRows: 3, wording: '3 empty rows are not imported' },
      { aboveHeader: 0, emptyRows: 1, wording: '1 empty row is not imported' },
      {
        aboveHeader: 2,
        emptyRows: 1,
        wording: 'Rows 1–2 above the header and 1 empty row are not imported',
      },
    ])
    .run(({ assert }, c) => {
      assert.equal(leftOutText(c.aboveHeader, c.emptyRows), c.wording)
    })
})
