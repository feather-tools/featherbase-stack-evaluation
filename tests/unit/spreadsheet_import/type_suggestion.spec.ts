import { test } from '@japa/runner'
import { suggestType } from '#values/main'
import { cellsOf } from '#tests/support/read_cells'
import { excelDate, type ExcelCell } from '#tests/support/workbook_builder'

const at = (d: number, m: number, y: number, h = 0, min = 0) => ({
  t: 'n' as const,
  v: excelDate(y, m, d, h, min),
  z: h || min ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy',
})

test.group('How a type is suggested', () => {
  test('Each suggested type')
    .with<{ type: string; column: ExcelCell[] }[]>([
      { type: 'yes_no', column: ['Yes', 'No', 'Yes'] },
      { type: 'whole_number', column: [4, 5, 3] },
      { type: 'number', column: [2.5, 3.75] },
      { type: 'date_time', column: [at(1, 3, 2026, 9, 15), at(2, 3, 2026, 10, 30)] },
      { type: 'date', column: [at(14, 6, 2024), at(15, 6, 2024)] },
      { type: 'text', column: ['Acme Traders', 'Bharat Metals', 'Kovai Tools', 'Delta Wire'] },
    ])
    .run(({ assert }, c) => {
      assert.equal(suggestType(cellsOf(c.column)).type, c.type)
    })
})
