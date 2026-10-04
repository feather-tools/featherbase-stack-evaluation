import { describe, expect, test } from 'bun:test'
import { suggestColumn } from '../../src/server/cells'
import type { WriteCell } from '../../src/server/spreadsheet'
import { excelDate } from '../files'
import { cellsOf, IST } from '../reading'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'

const suggested = (values: WriteCell[]) => suggestColumn(cellsOf(values), IST).type
/** The suggested type with its reason, as the review shows them. */
const suggestedWithWhy = (values: WriteCell[]) => { const s = suggestColumn(cellsOf(values), IST); return [s.type, s.why] }

describe('How a type is suggested', () => {
  describe('Each suggested type', () => {
    test('Yes/No: Yes, No, Yes', () => expect(suggestedWithWhy(['Yes', 'No', 'Yes'])).toEqual(['yes_no', 'Only yes and no values']))
    test('Whole number: 4, 5, 3', () => expect(suggestedWithWhy([4, 5, 3])).toEqual(['whole_number', 'Whole numbers']))
    test('Number: 2.5, 3.75', () => expect(suggestedWithWhy([2.5, 3.75])).toEqual(['number', 'Numbers']))
    test('Date & time: 01/03/2026 09:15', () => expect(suggestedWithWhy([excelDate(2026, 3, 1, 9, 15)])).toEqual(['datetime', 'Dates with times']))
    test('Date: 14/06/2024', () => expect(suggestedWithWhy([excelDate(2024, 6, 14)])).toEqual(['date', 'Dates']))
    test('Text: Acme Traders', () => expect(suggestedWithWhy(['Acme Traders'])).toEqual(['text', 'Text']))
    test('Percent: 12.5%, 8%, 10%', () => expect(suggestedWithWhy([{ v: 0.125, z: '0.0%' }, { v: 0.08, z: '0%' }, { v: 0.1, z: '0%' }])).toEqual(['percent', 'Percent cells']))
    test('Currency: ₹1,200.00, ₹850.00', () => expect(suggestedWithWhy([{ v: 1200, z: '"₹"#,##0.00' }, { v: 850, z: '"₹"#,##0.00' }])).toEqual(['currency', 'Currency cells']))
    test('Phone: +91 98000 40001, 9800040002', () => expect(suggestedWithWhy(['+91 98000 40001', '9800040002'])).toEqual(['phone', 'Phone numbers']))
    test('Date & time: 01/03/2026 09:15 written as text', () => expect(suggestedWithWhy(['01/03/2026 09:15'])).toEqual(['datetime', 'Dates with times']))
    test('Date: 14/06/2024 written as text', () => expect(suggestedWithWhy(['14/06/2024'])).toEqual(['date', 'Dates']))
    test('Email: a@acme.in', () => expect(suggestedWithWhy(['a@acme.in'])).toEqual(['email', 'Email addresses']))
    test('URL: acme.in, https://kovai.in', () => expect(suggestedWithWhy(['acme.in', 'https://kovai.in'])).toEqual(['url', 'Web addresses']))
    test('Multiple choice: "Red, Blue", "Blue" and "Red, Green", each 5 times', () =>
      expect(suggestedWithWhy([...Array(5).fill('Red, Blue'), ...Array(5).fill('Blue'), ...Array(5).fill('Red, Green')])).toEqual(['multiple_choice', '3 different values']))
    test('Single choice: Chennai, Mumbai and Pune, each 5 times', () =>
      expect(suggestedWithWhy([...Array(5).fill('Chennai'), ...Array(5).fill('Mumbai'), ...Array(5).fill('Pune')])).toEqual(['single_choice', '3 different values']))
  })

  test("A few values don't fit", async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const values = [...Array.from({ length: 38 }, (_, i) => (i % 5) + 1), 'n/a', 'n/a']
    const { plan } = await planFor(siraj, 'r.xlsx', xlsx([['Rating'], ...values.map((v) => [v])]), { startedFromModuleId: m.id })
    expect(plan.columns[0].type).toBe('whole_number')
    expect(plan.columns[0].fitText).toBe("2 of 40 don't fit")
  })

  test('Codes with leading zeros', () => {
    expect(suggested(['00042', '00105', '00731'])).toBe('text')
    expect(suggested([{ v: 42, z: '00000' }, { v: 105, z: '00000' }, { v: 731, z: '00000' }])).toBe('text')
  })

  test('Phone numbers as plain digits', () => {
    expect(suggested([9800040001, 9800040002, 9800040003])).toBe('phone')
  })

  test('One long value', () => {
    const s = suggestColumn(cellsOf([...Array.from({ length: 39 }, (_, i) => `note ${i}`), 'x'.repeat(300)]), IST)
    expect(s.type).toBe('long_text')
  })

  test('Why a type was suggested', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const six = ['Chennai', 'Mumbai', 'Pune', 'Delhi', 'Kolkata', 'Bengaluru']
    const { plan } = await planFor(siraj, 'c.xlsx', xlsx([['City'], ...Array.from({ length: 40 }, (_, i) => [six[i % 6]])]), { startedFromModuleId: m.id })
    expect(plan.columns[0].type).toBe('single_choice')
    expect(plan.columns[0].why).toBe('6 different values')
  })

  test('Mostly numbers', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const values = [...Array.from({ length: 17 }, (_, i) => (i % 5) + 1), 'n/a', 'n/a', 'twelve']
    const { plan } = await planFor(siraj, 'r.xlsx', xlsx([['Rating'], ...values.map((v) => [v])]), { startedFromModuleId: m.id })
    expect([plan.columns[0].type, plan.columns[0].why, plan.columns[0].fitText]).toEqual(['whole_number', 'Mostly whole numbers', "3 of 20 don't fit"])
    expect(suggestedWithWhy([1.5, 2.25, 3, 'n/a', 'x'])).toEqual(['number', 'Mostly numbers'])
  })

  test('Only formulas without values', () => {
    const noValue = { t: 'z', f: 'A2*2' } as unknown as WriteCell
    expect(suggestedWithWhy([noValue, noValue, noValue])).toEqual(['text', 'No saved values'])
  })

  test('A type I chose', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const cities = Array.from({ length: 15 }, (_, i) => [['Chennai', 'Mumbai', 'Pune'][i % 3]])
    const file = xlsx([['City'], ...cities])
    const before = await planFor(siraj, 'c.xlsx', file, { startedFromModuleId: m.id })
    expect(before.plan.columns[0].type).toBe('single_choice')
    const { plan } = await planFor(siraj, 'c.xlsx', file, { startedFromModuleId: m.id, columns: { '1': { type: 'text' } } })
    expect(plan.columns[0].why).toBe('Chosen by you')
  })
})
