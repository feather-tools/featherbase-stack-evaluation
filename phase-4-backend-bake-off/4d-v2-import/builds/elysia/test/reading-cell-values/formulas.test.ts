import { describe, expect, test } from 'bun:test'
import { readCase } from '../reading'

describe('Formulas', () => {
  describe('Each formula case', () => {
    test('=B2*2, showing 240, is stored 240', () => expect(readCase('whole_number', { v: 240, f: 'B2*2' }).stored).toBe('240'))
    test("=B2*2, saved without a value, doesn't fit", () =>
      expect(readCase('whole_number', { f: 'B2*2' })).toEqual({ stored: "doesn't fit", reason: 'has no saved value' }))
    test("an Excel error, such as #N/A, doesn't fit", () =>
      expect(readCase('text', { t: 'e', v: 0x2a })).toEqual({ stored: "doesn't fit", reason: 'is an Excel error' }))
  })
})
