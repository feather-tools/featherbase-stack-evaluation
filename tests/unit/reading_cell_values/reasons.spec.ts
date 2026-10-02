import { test } from '@japa/runner'
import { column, problemsOf } from '#tests/support/read_cells'
import type { ExcelCell } from '#tests/support/workbook_builder'
import type { ColumnShape } from '#values/types'

const named = (name: string, type: ColumnShape['type'], extra: Partial<ColumnShape> = {}) =>
  column(type, { name, ...extra })
const long = 'x'.repeat(300)

test.group("Reasons a value doesn't fit", () => {
  test('Each reason')
    .with<{ column: ColumnShape; cells: ExcelCell[]; problem: string }[]>([
      {
        column: named('Notes', 'text'),
        cells: [long],
        problem: `Notes: “${long}” is longer than 255 characters`,
      },
      {
        column: named('Quantity', 'whole_number'),
        cells: ['3.5'],
        problem: 'Quantity: “3.5” has decimals',
      },
      {
        column: named('Rating', 'whole_number'),
        cells: ['n/a'],
        problem: "Rating: “n/a” isn't a whole number",
      },
      {
        column: named('Price', 'number'),
        cells: ['twelve'],
        problem: "Price: “twelve” isn't a number",
      },
      {
        column: named('Amount', 'currency', { id: 1, currency: 'INR', decimalPlaces: 2 }),
        cells: [{ t: 'n', v: 12.345, z: '"₹"#,##0.00' }],
        problem: 'Amount: “12.345” has more decimals than ₹ allows',
      },
      {
        column: named('Discount', 'percent'),
        cells: ['n/a'],
        problem: "Discount: “n/a” isn't a percentage",
      },
      {
        column: named('Since', 'date'),
        cells: ['next week'],
        problem: "Since: “next week” isn't a date",
      },
      {
        column: named('Since', 'date'),
        cells: ['25/12/2020', '26/12/2020', '12/25/2020'],
        problem: "Since: “12/25/2020” isn't a date in day/month order",
      },
      {
        column: named('Active', 'yes_no'),
        cells: ['maybe'],
        problem: "Active: “maybe” isn't yes or no",
      },
      {
        column: named('City', 'single_choice', { id: 2, options: ['Chennai', 'Mumbai'] }),
        cells: ['Pune'],
        problem: "City: “Pune” isn't one of the options",
      },
      {
        column: named('Email', 'email'),
        cells: ['kovai@'],
        problem: "Email: “kovai@” isn't an email address",
      },
      {
        column: named('Website', 'url'),
        cells: ['not a link'],
        problem: "Website: “not a link” isn't a web address",
      },
      {
        column: named('Phone', 'phone'),
        cells: ['12'],
        problem: "Phone: “12” isn't a phone number",
      },
      {
        column: named('Total', 'whole_number'),
        cells: [{ t: 'z', f: 'B2*2' }],
        problem: 'Total: has no saved value',
      },
      {
        column: named('Total', 'whole_number'),
        cells: [{ t: 'e', w: '#N/A' }],
        problem: 'Total: “#N/A” is an Excel error',
      },
      {
        column: named('Amount', 'currency', { id: 1, currency: 'INR', decimalPlaces: 2 }),
        cells: [{ t: 'n', v: 50, z: '[$$-409]#,##0.00' }],
        problem: 'Amount: “50” is in $, not ₹',
      },
    ])
    .run(({ assert }, c) => {
      assert.deepEqual(problemsOf(c.column, c.cells), [c.problem])
    })
})
