import { test } from '@japa/runner'
import { suggestType } from '#values/main'
import { cellsOf, INDIA } from '#tests/support/read_cells'
import { excelDate, type ExcelCell } from '#tests/support/workbook_builder'
import { planColumns, reviewColumn } from '#imports/column_planner'

const at = (d: number, m: number, y: number, h = 0, min = 0) => ({
  t: 'n' as const,
  v: excelDate(y, m, d, h, min),
  z: h || min ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy',
})
const times = (n: number, values: ExcelCell[]) => Array.from({ length: n }, () => values).flat()
const RUPEES = '"₹"#,##0.00'

test.group('How a type is suggested', () => {
  test('Each suggested type')
    .with<{ type: string; column: ExcelCell[] }[]>([
      { type: 'yes_no', column: ['Yes', 'No', 'Yes'] },
      {
        type: 'percent',
        column: [
          { t: 'n', v: 0.125, z: '0.0%' },
          { t: 'n', v: 0.08, z: '0%' },
          { t: 'n', v: 0.1, z: '0%' },
        ],
      },
      {
        type: 'currency',
        column: [
          { t: 'n', v: 1200, z: RUPEES },
          { t: 'n', v: 850, z: RUPEES },
        ],
      },
      { type: 'phone', column: ['+91 98000 40001', '9800040002'] },
      { type: 'whole_number', column: [4, 5, 3] },
      { type: 'number', column: [2.5, 3.75] },
      { type: 'date_time', column: [at(1, 3, 2026, 9, 15), at(2, 3, 2026, 10, 30)] },
      { type: 'date', column: [at(14, 6, 2024), at(15, 6, 2024)] },
      { type: 'email', column: ['a@acme.in'] },
      { type: 'url', column: ['acme.in', 'https://kovai.in'] },
      { type: 'multiple_choice', column: times(5, ['Red, Blue', 'Blue', 'Red, Green']) },
      { type: 'single_choice', column: times(5, ['Chennai', 'Mumbai', 'Pune']) },
      { type: 'text', column: ['Acme Traders', 'Bharat Metals', 'Kovai Tools', 'Delta Wire'] },
    ])
    .run(({ assert }, c) => {
      assert.equal(suggestType(cellsOf(c.column)).type, c.type)
    })

  test("A few values don't fit", ({ assert }) => {
    const values: ExcelCell[] = Array.from({ length: 40 }, (_, i) =>
      i === 15 || i === 29 ? 'n/a' : (i % 5) + 1
    )
    const cells = cellsOf(values)
    const data = cells.map((cell, i) => ({ rowNumber: i + 2, cells: [cell] }))
    const [planned] = planColumns({
      upload: { memo: new Map() },
      rowsKey: 'k',
      data,
      names: ['Rating'],
      overrides: {},
      me: INDIA,
    })
    const review = reviewColumn(planned, data, INDIA)
    assert.equal(review.type, 'whole_number')
    assert.equal(review.fit, "2 of 40 don't fit")
  })

  test('Codes with leading zeros', ({ assert }) => {
    assert.equal(suggestType(cellsOf(['00042', '00105', '00731'])).type, 'text')
  })

  test('F2: codes held as numbers and shown with leading zeros are Text', ({ assert }) => {
    const codes: ExcelCell[] = [43, 105, 731].map((v) => ({ t: 'n', v, z: '00000' }))
    assert.equal(suggestType(cellsOf(codes)).type, 'text')
  })

  test('Phone numbers as plain digits', ({ assert }) => {
    assert.equal(suggestType(cellsOf([9800040001, 9800040002, 9800040003])).type, 'phone')
  })

  test('One long value', ({ assert }) => {
    const notes = [...Array.from({ length: 39 }, (_, i) => `Short note ${i}`), 'x'.repeat(300)]
    assert.equal(suggestType(cellsOf(notes)).type, 'long_text')
  })

  test('Why a type was suggested', ({ assert }) => {
    const cities = ['Chennai', 'Mumbai', 'Pune', 'Delhi', 'Kochi', 'Madurai']
    const suggestion = suggestType(cellsOf(Array.from({ length: 40 }, (_, i) => cities[i % 6])))
    assert.deepEqual(suggestion, { type: 'single_choice', why: '6 different values' })
  })

  test('Mostly numbers', ({ assert }) => {
    const values: ExcelCell[] = [...times(17, [4]), 'n/a', 'n/a', 'twelve']
    const cells = cellsOf(values)
    assert.deepEqual(suggestType(cells, INDIA), {
      type: 'whole_number',
      why: 'Mostly whole numbers',
    })
    const [planned] = planColumns({
      upload: { memo: new Map() },
      rowsKey: 'g1',
      data: cells.map((cell, i) => ({ rowNumber: i + 2, cells: [cell] })),
      names: ['Rating'],
      overrides: {},
      me: INDIA,
    })
    const reviewed = reviewColumn(
      planned,
      cells.map((cell, i) => ({ rowNumber: i + 2, cells: [cell] })),
      INDIA
    )
    assert.equal(reviewed.fit, "3 of 20 don't fit")
    assert.deepEqual(suggestType(cellsOf([...times(6, [2.5]), 'n/a', 'n/a']), INDIA), {
      type: 'number',
      why: 'Mostly numbers',
    })
  })

  test('Only formulas without values', ({ assert }) => {
    const cells = cellsOf(times(12, [{ t: 'z', f: 'B2*2' }]))
    assert.deepEqual(suggestType(cells, INDIA), { type: 'text', why: 'No saved values' })
  })

  test('A type I chose', ({ assert }) => {
    const cities = ['Chennai', 'Mumbai', 'Pune']
    const cells = cellsOf(Array.from({ length: 30 }, (_, i) => cities[i % 3]))
    const data = cells.map((cell, i) => ({ rowNumber: i + 2, cells: [cell] }))
    const plan = (overrides: Record<string, any>) =>
      planColumns({
        upload: { memo: new Map() },
        rowsKey: 'chosen',
        data,
        names: ['City'],
        overrides,
        me: INDIA,
      })[0]
    assert.equal(plan({}).column.type, 'single_choice')
    const chosen = plan({ 1: { type: 'text' } })
    assert.equal(reviewColumn(chosen, data, INDIA).why, 'Chosen by you')
  })
})
