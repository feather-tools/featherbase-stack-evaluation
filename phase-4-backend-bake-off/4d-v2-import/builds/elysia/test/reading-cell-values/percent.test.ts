import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'
import { readAll, readCase } from '../reading'

describe('Percent', () => {
  describe('Each Percent case', () => {
    test('0.125 shown 12.5% is stored 12.5, shown 12.5%', () => {
      expect(readCase('percent', { v: 0.125, z: '0.0%' })).toEqual({ stored: '12.5', shown: '12.5%' })
    })
    test('0.125 shown 12.50% is stored 12.5, shown 12.50%', () => {
      expect(readCase('percent', { v: 0.125, z: '0.00%' })).toEqual({ stored: '12.5', shown: '12.50%' })
    })
    test('0.125 shown 13% is stored 12.5, shown 13%', () => {
      expect(readCase('percent', { v: 0.125, z: '0%' })).toEqual({ stored: '12.5', shown: '13%' })
    })
    test('a plain number 12.5 is stored 12.5, shown 12.5%', () => {
      expect(readCase('percent', 12.5)).toEqual({ stored: '12.5', shown: '12.5%' })
    })
    test('the text "12.5%" is stored 12.5, shown 12.5%', () => {
      expect(readCase('percent', '12.5%')).toEqual({ stored: '12.5', shown: '12.5%' })
    })
    test('the text "n/a" doesn\'t fit', () => {
      expect(readCase('percent', 'n/a')).toEqual({ stored: "doesn't fit", reason: "isn't a percentage" })
    })
  })

  test('I see how plain numbers were read', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'prices.xlsx', xlsx([['Discount'], [12.5], [8], [10]]), {
      startedFromModuleId: m.id, columns: { '1': { type: 'percent' } },
    })
    expect(plan.columns[0].notes).toContainEqual({ kind: 'percentReading', text: 'Plain numbers read as percentages (12.5 = 12.5%)', action: 'Read as fractions' })
  })

  test('I read them as fractions', () => {
    const r = readAll('percent', [0.125, 0.08], { reading: { percentReading: 'fractions' } })
    expect(r.cases[0]).toEqual({ stored: '12.5', shown: '12.5%' })
    expect(r.cases[1].stored).toBe('8')
  })
})
