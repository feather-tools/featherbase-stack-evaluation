import { describe, expect, test } from 'bun:test'
import { suggestColumn } from '../../src/server/cells'
import type { WriteCell } from '../../src/server/spreadsheet'
import { excelDate } from '../files'
import { cellsOf, IST } from '../reading'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { xlsx } from '../files'

const suggested = (values: WriteCell[]) => suggestColumn(cellsOf(values), IST).type

describe('How a type is suggested', () => {
  describe('Each suggested type', () => {
    test('Yes/No: Yes, No, Yes', () => expect(suggested(['Yes', 'No', 'Yes'])).toBe('yes_no'))
    test('Whole number: 4, 5, 3', () => expect(suggested([4, 5, 3])).toBe('whole_number'))
    test('Number: 2.5, 3.75', () => expect(suggested([2.5, 3.75])).toBe('number'))
    test('Date & time: 01/03/2026 09:15', () => expect(suggested([excelDate(2026, 3, 1, 9, 15)])).toBe('datetime'))
    test('Date: 14/06/2024', () => expect(suggested([excelDate(2024, 6, 14)])).toBe('date'))
    test('Text: Acme Traders', () => expect(suggested(['Acme Traders'])).toBe('text'))
    test('Percent: 12.5%, 8%, 10%', () => expect(suggested([{ v: 0.125, z: '0.0%' }, { v: 0.08, z: '0%' }, { v: 0.1, z: '0%' }])).toBe('percent'))
    test('Currency: ₹1,200.00, ₹850.00', () => expect(suggested([{ v: 1200, z: '"₹"#,##0.00' }, { v: 850, z: '"₹"#,##0.00' }])).toBe('currency'))
    test('Phone: +91 98000 40001, 9800040002', () => expect(suggested(['+91 98000 40001', '9800040002'])).toBe('phone'))
    test('Date & time: 01/03/2026 09:15 written as text', () => expect(suggested(['01/03/2026 09:15'])).toBe('datetime'))
    test('Date: 14/06/2024 written as text', () => expect(suggested(['14/06/2024'])).toBe('date'))
    test('Email: a@acme.in', () => expect(suggested(['a@acme.in'])).toBe('email'))
    test('URL: acme.in, https://kovai.in', () => expect(suggested(['acme.in', 'https://kovai.in'])).toBe('url'))
    test('Multiple choice: "Red, Blue", "Blue" and "Red, Green", each 5 times', () =>
      expect(suggested([...Array(5).fill('Red, Blue'), ...Array(5).fill('Blue'), ...Array(5).fill('Red, Green')])).toBe('multiple_choice'))
    test('Single choice: Chennai, Mumbai and Pune, each 5 times', () =>
      expect(suggested([...Array(5).fill('Chennai'), ...Array(5).fill('Mumbai'), ...Array(5).fill('Pune')])).toBe('single_choice'))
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
})
