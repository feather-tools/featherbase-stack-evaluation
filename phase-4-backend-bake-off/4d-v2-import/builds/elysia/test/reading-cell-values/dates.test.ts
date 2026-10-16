import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { excelDate, xlsx } from '../files'
import { readCase } from '../reading'

describe('Dates and times', () => {
  describe('Each date and time case', () => {
    test('Date: 14 June 2024 (shown 14/06/2024) is stored 14 June 2024, shown 14/06/2024', () => {
      expect(readCase('date', excelDate(2024, 6, 14))).toEqual({ stored: '2024-06-14', shown: '14/06/2024' })
    })
    test('Date & time: 14 June 2024 09:45:07.250 (shown 14/06/2024 09:45) is stored to the millisecond, shown 14/06/2024 09:45', () => {
      // read in my time zone, India Standard Time (UTC+5:30)
      expect(readCase('datetime', excelDate(2024, 6, 14, 9, 45, 7, 250)))
        .toEqual({ stored: '2024-06-14T04:15:07.250Z', shown: '14/06/2024 09:45' })
    })
    test('Date & time: 1 March 2026 09:14:59.9999 (shown 01/03/2026 09:15) is stored 09:15:00.000, shown 01/03/2026 09:15', () => {
      const serial = 46082 + (9 * 3600 + 14 * 60 + 59.9999) / 86_400 // 1 March 2026 is serial 46082
      expect(readCase('datetime', { v: serial, z: 'dd/mm/yyyy hh:mm' }))
        .toEqual({ stored: '2026-03-01T03:45:00.000Z', shown: '01/03/2026 09:15' })
    })
  })

  const meetings = () => xlsx([['Meeting'], [excelDate(2026, 3, 1, 9, 15)], [excelDate(2026, 3, 2, 10, 30)]])

  test('I see my time zone', async () => {
    const siraj = await person('Siraj', { timeZone: 'Asia/Kolkata' })
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'meetings.xlsx', meetings(), { startedFromModuleId: m.id })
    expect(plan.columns[0].type).toBe('datetime')
    expect(plan.columns[0].notes).toContainEqual({ kind: 'timeZone', text: 'Times read as India Standard Time', action: 'Change' })
  })

  const precise = () => xlsx([['Logged'], ...[[9, 45, 7, 250], [10, 5, 0, 0], [11, 30, 12, 0]].map(([h, mi, s, ms], i) =>
    [excelDate(2024, 6, 14 + i, h, mi, s, ms, i === 2 ? 'dd/mm/yyyy hh:mm:ss' : 'dd/mm/yyyy hh:mm')])])

  test('How precisely times are shown', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'log.xlsx', precise(), { startedFromModuleId: m.id })
    expect(plan.columns[0].notes).toContainEqual({ kind: 'timeShownTo', text: 'Shown to the minute, as most cells show', action: 'Change' })
  })

  test('I show seconds', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'log.xlsx', precise(), { startedFromModuleId: m.id, columns: { '1': { settings: { timeShownTo: 'seconds' } } } })
    expect(plan.columns[0].samples[0]).toBe('14/06/2024 09:45:07')
    expect(plan.columns[0].notes).toContainEqual({ kind: 'timeShownTo', text: 'Shown to the second', action: 'Change' })
  })

  test('I change the time zone', async () => {
    const siraj = await person('Siraj', { timeZone: 'Asia/Kolkata' })
    const m = await moduleNamed('Purchasing', [siraj])
    const { line } = await runImport(siraj, 'meetings.xlsx', meetings(), {
      startedFromModuleId: m.id, columns: { '1': { reading: { timeZone: 'UTC' } } },
    })
    const { rows } = await recordsByName(siraj, line.tableId!)
    expect(rows[0].Meeting).toBe('2026-03-01T09:15:00.000Z')
  })
})
