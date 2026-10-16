import { describe, expect, test } from 'bun:test'
import Decimal from 'decimal.js'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'
import { readCase } from '../reading'

describe('Numbers and currency', () => {
  describe('Each number and currency case', () => {
    test('Whole number: 4 is stored 4, shown 4', () => {
      expect(readCase('whole_number', 4)).toEqual({ stored: '4', shown: '4' })
    })
    test("Whole number: 3.5 (shown 4) doesn't fit", () => {
      expect(readCase('whole_number', { v: 3.5, z: '0' })).toEqual({ stored: "doesn't fit", reason: 'has decimals' })
    })
    test('Whole number: the text "42" is stored 42, shown 42', () => {
      expect(readCase('whole_number', '42')).toEqual({ stored: '42', shown: '42' })
    })
    test('Number: the text "twelve" doesn\'t fit', () => {
      expect(readCase('number', 'twelve')).toEqual({ stored: "doesn't fit", reason: "isn't a number" })
    })
    test('Number: 12.345 (shown 12.35) is stored 12.345, shown 12.35', () => {
      expect(readCase('number', { v: 12.345, z: '0.00' })).toEqual({ stored: '12.345', shown: '12.35' })
    })
    test('Number: 0.30000000000000004 (from =0.1+0.2) is stored 0.3, shown 0.3', () => {
      expect(readCase('number', { v: 0.1 + 0.2, f: '0.1+0.2' })).toEqual({ stored: '0.3', shown: '0.3' })
    })
    test('Number: 1.23E-16 is stored 1.23E-16, shown 1.23E-16', () => {
      const r = readCase('number', 1.23e-16)
      expect(new Decimal(r.stored as string).equals('1.23e-16')).toBe(true)
      expect(r.shown).toBe('1.23E-16')
    })
    test('Currency: 1234.5 (shown ₹1,234.50) is stored 1234.50, shown ₹1,234.50', () => {
      expect(readCase('currency', { v: 1234.5, z: '"₹"#,##0.00' })).toEqual({ stored: '1234.50', shown: '₹1,234.50' })
    })
    test("Currency (₹, 2 decimals): 12.345 (shown ₹12.35) doesn't fit", () => {
      expect(readCase('currency', { v: 12.345, z: '"₹"#,##0.00' }, { settings: { currency: 'INR', decimals: 2 } }))
        .toEqual({ stored: "doesn't fit", reason: 'has more decimals than ₹ allows' })
    })
    test("Currency (₹): 50 (shown $50.00) doesn't fit", () => {
      expect(readCase('currency', { v: 50, z: '"$"#,##0.00' }, { settings: { currency: 'INR' } }))
        .toEqual({ stored: "doesn't fit", reason: 'is in $, not ₹' })
    })
  })

  async function planNumbers(cells: unknown[], choices: object = {}) {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'prices.xlsx', xlsx([['Price'], ...cells.map((c) => [c as never])]), { startedFromModuleId: m.id, ...choices })
    return plan.columns[0]
  }
  const twoDecimalsMostly = () => [
    ...Array.from({ length: 30 }, (_, i) => ({ v: 10 + i + 0.25, z: '0.00' })),
    ...Array.from({ length: 10 }, (_, i) => ({ v: 100 + i, z: '0' })),
  ]
  const rupeesMostly = () => [
    ...Array.from({ length: 30 }, (_, i) => ({ v: 100 + i, z: '"₹"#,##0.00' })),
    { v: 50, z: '"$"#,##0.00' }, { v: 60, z: '"$"#,##0.00' },
  ]

  test('The most common format', async () => {
    const col = await planNumbers(twoDecimalsMostly(), { columns: { '1': { type: 'number' } } })
    expect(col.settings.decimals).toBe(2)
    expect(col.notes.map((n) => n.text)).toContain('2 decimal places, as most cells show')
  })

  test('The most common currency', async () => {
    const col = await planNumbers(rupeesMostly())
    expect(col.type).toBe('currency')
    expect(col.notes.map((n) => n.text)).toContain('₹, as most cells show')
    expect(col.fitText).toBe("2 of 32 don't fit")
    expect(col.misfits.map((m) => m.reason)).toEqual(['is in $, not ₹', 'is in $, not ₹'])
  })

  test('I change the currency', async () => {
    const col = await planNumbers(rupeesMostly(), { columns: { '1': { settings: { currency: 'USD' } } } })
    expect(col.fitText).toBe("30 of 32 don't fit")
    expect(new Set(col.misfits.map((m) => m.reason))).toEqual(new Set(['is in ₹, not $']))
    expect(col.samples).toEqual(['₹100.00', '₹101.00', '₹102.00']) // values that don't fit are shown as written
  })

  test('I change the decimal places', async () => {
    const cells = [{ v: 12.345, z: '0.00' }, { v: 1.5, z: '0.00' }, { v: 2, z: '0.00' }]
    const before = await planNumbers(cells, { columns: { '1': { type: 'number' } } })
    expect(before.samples[0]).toBe('12.35')
    const after = await planNumbers(cells, { columns: { '1': { type: 'number', settings: { decimals: 3 } } } })
    expect(after.settings.decimals).toBe(3)
    expect(after.samples[0]).toBe('12.345')
    expect(after.notes.map((n) => n.text)).toContain('3 decimal places')
  })

  test('Cells in General format', async () => {
    const col = await planNumbers([12.5, 1.23e-16, 3, 4.75], { columns: { '1': { type: 'number' } } })
    expect(col.settings.decimals).toBeNull()
    expect(col.samples).toEqual(['12.5', '1.23E-16', '3'])
  })

  test('A column changed to Currency', async () => {
    const col = await planNumbers([12.5, 3, 4.75], { columns: { '1': { type: 'currency' } } })
    expect([col.settings.currency, col.settings.decimals, col.samples]).toEqual(['INR', 2, ['₹12.50', '₹3.00', '₹4.75']])
    const changed = await planNumbers([12.5, 3, 4.75], { columns: { '1': { type: 'currency', settings: { currency: 'USD', decimals: 0 } } } })
    expect([changed.settings.currency, changed.settings.decimals]).toEqual(['USD', 0])
  })

  test('Rs means rupees', () => {
    expect(readCase('currency', 'Rs 1,200', { settings: { currency: 'INR', decimals: 2 } })).toEqual({ stored: '1200.00', shown: '₹1,200.00' })
  })
})
