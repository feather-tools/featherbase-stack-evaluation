import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'
import { excelDate } from '#tests/support/workbook_builder'

test.group('Reading cell values: Dates and times', () => {
  test('Each date and time case')
    .with([
      {
        type: 'date' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14), z: 'dd/mm/yyyy' },
        stored: '2024-06-14',
        shown: '14/06/2024',
      },
      {
        // 14 June 2024 09:45:07.250, read in my time zone (India, UTC+05:30)
        type: 'date_time' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14, 9, 45, 7, 250), z: 'dd/mm/yyyy hh:mm' },
        stored: '2024-06-14T04:15:07.250Z',
        shown: '14/06/2024 09:45',
      },
      {
        // 1 March 2026 09:14:59.9999: Excel's held value, rounded to the millisecond
        type: 'date_time' as const,
        cell: { t: 'n' as const, v: 46082.38541666551, z: 'dd/mm/yyyy hh:mm' },
        stored: '2026-03-01T03:45:00.000Z',
        shown: '01/03/2026 09:15',
      },
    ])
    .run(({ assert }, c) => {
      assert.deepEqual(readOne(column(c.type), c.cell), {
        fits: true,
        stored: c.stored,
        shown: c.shown,
      })
    })

  test('I see my time zone', ({ assert }) => {
    const { reading } = readColumn(column('date_time', { name: 'Delivered at' }), [
      { t: 'n', v: excelDate(2026, 3, 1, 9, 15), z: 'dd/mm/yyyy hh:mm' },
    ])
    const note = reading.notes.find((n) => n.kind === 'time_zone')
    assert.equal(note?.text, 'Times read as India Standard Time')
    assert.equal(note?.action?.label, 'Change')
  })

  test('I change the time zone', ({ assert }) => {
    const { results } = readColumn(
      column('date_time'),
      [{ t: 'n', v: excelDate(2026, 3, 1, 9, 15), z: 'dd/mm/yyyy hh:mm' }],
      { overrides: { timeZone: 'UTC' } }
    )
    assert.isTrue(results[0].fits)
    assert.equal(results[0].fits && results[0].stored, '2026-03-01T09:15:00.000Z')
  })
})
