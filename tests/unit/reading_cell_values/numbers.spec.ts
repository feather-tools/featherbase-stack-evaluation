import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'
import type { ColumnShape } from '#values/types'
import type { ExcelCell } from '#tests/support/workbook_builder'

const RUPEES = '"₹"#,##0.00'
const DOLLARS = '[$$-409]#,##0.00'

type NumberCase = {
  column: ColumnShape
  cell: ExcelCell
  stored?: string
  shown?: string
  reason?: string
}

test.group('Reading cell values: Numbers and currency', () => {
  test('Each number and currency case')
    .with<NumberCase[]>([
      { column: column('whole_number'), cell: 4, stored: '4', shown: '4' },
      { column: column('whole_number'), cell: { t: 'n', v: 3.5, z: '0' }, reason: 'has decimals' },
      { column: column('whole_number'), cell: '42', stored: '42', shown: '42' },
      { column: column('number'), cell: 'twelve', reason: "isn't a number" },
      {
        column: column('number'),
        cell: { t: 'n', v: 12.345, z: '0.00' },
        stored: '12.345',
        shown: '12.35',
      },
      { column: column('number'), cell: { t: 'n', v: 0.1 + 0.2 }, stored: '0.3', shown: '0.3' },
      {
        column: column('number'),
        cell: { t: 'n', v: 1.23e-16, z: '0.00E+00' },
        stored: '0.000000000000000123',
        shown: '1.23E-16',
      },
      {
        column: column('currency'),
        cell: { t: 'n', v: 1234.5, z: RUPEES },
        stored: '1234.50',
        shown: '₹1,234.50',
      },
      {
        column: column('currency', { id: 1, currency: 'INR', decimalPlaces: 2 }),
        cell: { t: 'n', v: 12.345, z: RUPEES },
        reason: 'has more decimals than ₹ allows',
      },
      {
        column: column('currency', { id: 1, currency: 'INR', decimalPlaces: 2 }),
        cell: { t: 'n', v: 50, z: DOLLARS },
        reason: 'is in $, not ₹',
      },
    ])
    .run(({ assert }, c) => {
      const result = readOne(c.column, c.cell)
      if (c.reason) {
        assert.deepEqual(result, { fits: false, reason: c.reason })
      } else {
        assert.deepEqual(result, { fits: true, stored: c.stored!, shown: c.shown! })
      }
    })

  test('The most common format', ({ assert }) => {
    const cells: ExcelCell[] = [
      ...Array.from({ length: 30 }, (_, i) => ({ t: 'n' as const, v: i + 0.25, z: '0.00' })),
      ...Array.from({ length: 10 }, (_, i) => ({ t: 'n' as const, v: i, z: '0' })),
    ]
    const { reading } = readColumn(column('number', { name: 'Price' }), cells)
    assert.equal(reading.decimalPlaces, 2)
    assert.equal(
      reading.notes.find((n) => n.kind === 'decimal_places')?.text,
      '2 decimal places, as most cells show'
    )
  })

  const mostlyRupees: ExcelCell[] = [
    ...Array.from({ length: 30 }, (_, i) => ({ t: 'n' as const, v: 100 + i, z: RUPEES })),
    { t: 'n', v: 50, z: DOLLARS },
    { t: 'n', v: 60, z: DOLLARS },
  ]

  test('The most common currency', ({ assert }) => {
    const { reading, results } = readColumn(column('currency', { name: 'Amount' }), mostlyRupees)
    assert.equal(reading.currency, 'INR')
    assert.equal(reading.notes.find((n) => n.kind === 'currency')?.text, '₹, as most cells show')
    const misfits = results.filter((r) => !r.fits)
    assert.deepEqual(misfits, [
      { fits: false, reason: 'is in $, not ₹' },
      { fits: false, reason: 'is in $, not ₹' },
    ])
  })

  test('I change the currency', ({ assert }) => {
    const { results } = readColumn(column('currency', { name: 'Amount' }), mostlyRupees, {
      overrides: { currency: 'USD' },
    })
    assert.isTrue(results[30].fits && results[31].fits)
    const misfits = results.filter((r) => !r.fits)
    assert.lengthOf(misfits, 30)
    assert.deepEqual(misfits[0], { fits: false, reason: 'is in ₹, not $' })
  })

  test('I change the decimal places', ({ assert }) => {
    const cells: ExcelCell[] = [{ t: 'n', v: 12.345, z: '0.00' }]
    const { results } = readColumn(column('number'), cells, { overrides: { decimalPlaces: 3 } })
    assert.deepEqual(results[0], { fits: true, stored: '12.345', shown: '12.345' })
  })
})
