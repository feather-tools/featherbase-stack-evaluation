import { test } from '@japa/runner'
import { column, INDIA, readColumn, readOne } from '#tests/support/read_cells'
import { excelDate } from '#tests/support/workbook_builder'

/** A viewer who reads month first, in India's time zone. */
const MONTH_FIRST = { timeZone: 'Asia/Kolkata', dateOrder: 'mdy' as const, country: 'US' }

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
      {
        // A date with a time doesn't fit a Date column...
        type: 'date' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14, 9, 45), z: 'dd/mm/yyyy hh:mm' },
        reason: "isn't a date",
      },
      {
        // ...unless the time is midnight.
        type: 'date' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14), z: 'dd/mm/yyyy hh:mm' },
        stored: '2024-06-14',
        shown: '14/06/2024',
      },
    ] as {
      type: 'date' | 'date_time'
      cell: any
      stored?: string
      shown?: string
      reason?: string
    }[])
    .run(({ assert }, c) => {
      assert.deepEqual(
        readOne(column(c.type), c.cell),
        c.reason
          ? { fits: false, reason: c.reason }
          : { fits: true, stored: c.stored, shown: c.shown }
      )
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

  test("V8: a date is shown in its cell's format, not in my date order")
    .with([
      {
        type: 'date' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14), z: 'dd/mm/yyyy' },
        me: MONTH_FIRST,
        shown: '14/06/2024',
      },
      {
        type: 'date' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14), z: 'd mmm yyyy' },
        me: MONTH_FIRST,
        shown: '14 Jun 2024',
      },
      {
        type: 'date_time' as const,
        cell: { t: 'n' as const, v: excelDate(2024, 6, 14, 9, 45), z: 'mm/dd/yyyy hh:mm' },
        me: INDIA,
        shown: '06/14/2024 09:45',
      },
      {
        // A date written as text, read day first: shown day first.
        type: 'date' as const,
        cell: '25/12/2020',
        me: { ...MONTH_FIRST, dateOrder: 'dmy' as const },
        shown: '25/12/2020',
        viewer: MONTH_FIRST,
      },
    ])
    .run(({ assert }, c) => {
      const { results } = readColumn(column(c.type), [c.cell], { me: c.me, viewer: c.viewer })
      assert.equal(results[0].fits && results[0].shown, c.shown)
    })

  test('How precisely times are shown', ({ assert }) => {
    const { reading } = readColumn(column('date_time'), [
      { t: 'n', v: excelDate(2024, 6, 14, 9, 45, 7, 250), z: 'dd/mm/yyyy hh:mm' },
      { t: 'n', v: excelDate(2024, 6, 15, 10, 5), z: 'dd/mm/yyyy hh:mm' },
      { t: 'n', v: excelDate(2024, 6, 16, 11, 0, 30), z: 'dd/mm/yyyy hh:mm:ss' },
    ])
    const note = reading.notes.find((n) => n.kind === 'time_precision')
    assert.equal(note?.text, 'Shown to the minute, as most cells show')
    assert.equal(note?.action?.label, 'Change')
  })

  test('I show seconds', ({ assert }) => {
    const { reading, results } = readColumn(
      column('date_time'),
      [{ t: 'n', v: excelDate(2024, 6, 14, 9, 45, 7, 250), z: 'dd/mm/yyyy hh:mm' }],
      { overrides: { timePrecision: 'second' } }
    )
    assert.equal(results[0].fits && results[0].shown, '14/06/2024 09:45:07')
    assert.equal(results[0].fits && results[0].stored, '2024-06-14T04:15:07.250Z')
    const note = reading.notes.find((n) => n.kind === 'time_precision')
    assert.equal(note?.text, 'Shown to the second')
  })

  test('How precisely times are shown: cells that show milliseconds', ({ assert }) => {
    const { reading, results } = readColumn(column('date_time'), [
      { t: 'n', v: excelDate(2024, 6, 15, 9, 45, 7, 250), z: 'dd/mm/yyyy hh:mm:ss.000' },
    ])
    assert.equal(
      reading.notes.find((n) => n.kind === 'time_precision')?.text,
      'Shown to the millisecond, as most cells show'
    )
    assert.equal(results[0].fits && results[0].shown, '15/06/2024 09:45:07.250')
  })
})
