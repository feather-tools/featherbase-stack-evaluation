import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'
import { readAll } from '../reading'

describe('Dates written as text', () => {
  describe('Each text-date case', () => {
    test('"11/02/2021", "25/12/2020": day/month, 11 February 2021', () => {
      const r = readAll('date', ['11/02/2021', '25/12/2020'])
      expect(r.reading.dateOrder).toBe('day/month')
      expect(r.cases[0].stored).toBe('2021-02-11')
    })
    test('"11/02/2021", "12/25/2020": month/day, 2 November 2021', () => {
      const r = readAll('date', ['11/02/2021', '12/25/2020'])
      expect(r.reading.dateOrder).toBe('month/day')
      expect(r.cases[0].stored).toBe('2021-11-02')
    })
    test('"11/02/2021", "03/04/2021" (every one could be either): my own date order', () => {
      const mine = readAll('date', ['11/02/2021', '03/04/2021'], {}, { timeZone: 'Asia/Kolkata', dateOrder: 'day/month', country: 'IN' })
      expect(mine.reading.dateOrder).toBe('day/month')
      expect(mine.cases[0].stored).toBe('2021-02-11')
      const american = readAll('date', ['11/02/2021', '03/04/2021'], {}, { timeZone: 'America/New_York', dateOrder: 'month/day', country: 'US' })
      expect(american.cases[0].stored).toBe('2021-11-02')
    })
    test('"11/02/2021", "25/12/2020", "26/12/2020", "12/25/2020": the order most values fit, day/month', () => {
      const r = readAll('date', ['11/02/2021', '25/12/2020', '26/12/2020', '12/25/2020'])
      expect(r.reading.dateOrder).toBe('day/month')
      expect(r.cases[0].stored).toBe('2021-02-11')
      expect(r.cases[3]).toEqual({ stored: "doesn't fit", reason: "isn't a date in day/month order" })
    })
  })

  test('I see the order', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'since.csv', new TextEncoder().encode('Since\n11/02/2021\n25/12/2020\n'), {
      startedFromModuleId: m.id, columns: { '1': { type: 'date' } },
    })
    expect(plan.columns[0].reading.dateOrder).toBe('day/month')
    expect(plan.columns[0].notes).toContainEqual({ kind: 'dateOrder', text: 'Dates read as day/month', action: 'Change' })
  })

  test('I change the order', () => {
    const r = readAll('date', ['11/02/2021', '25/12/2020'], { reading: { dateOrder: 'month/day' } })
    expect(r.cases[0].stored).toBe('2021-11-02')
    expect(r.cases[1]).toEqual({ stored: "doesn't fit", reason: "isn't a date in month/day order" })
  })
})
