import { describe, expect, test } from 'bun:test'
import { suggestColumn } from '../../src/server/cells'
import type { WriteCell } from '../../src/server/spreadsheet'
import { excelDate } from '../files'
import { cellsOf, IST } from '../reading'

const suggested = (values: WriteCell[]) => suggestColumn(cellsOf(values), IST).type

describe('How a type is suggested', () => {
  describe('Each suggested type', () => {
    test('Yes/No: Yes, No, Yes', () => expect(suggested(['Yes', 'No', 'Yes'])).toBe('yes_no'))
    test('Whole number: 4, 5, 3', () => expect(suggested([4, 5, 3])).toBe('whole_number'))
    test('Number: 2.5, 3.75', () => expect(suggested([2.5, 3.75])).toBe('number'))
    test('Date & time: 01/03/2026 09:15', () => expect(suggested([excelDate(2026, 3, 1, 9, 15)])).toBe('datetime'))
    test('Date: 14/06/2024', () => expect(suggested([excelDate(2024, 6, 14)])).toBe('date'))
    test('Text: Acme Traders', () => expect(suggested(['Acme Traders'])).toBe('text'))
  })
})
