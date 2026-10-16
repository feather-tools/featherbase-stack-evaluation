import { describe, expect, test } from 'bun:test'
import { readCase } from '../reading'

describe('Yes/No', () => {
  describe('Each Yes/No case', () => {
    for (const [label, cell] of [['an Excel TRUE cell', true], ['Yes', 'Yes'], ['Y', 'Y'], ['1', 1], ['true', 'true'], ['YES in capitals', 'YES'], ['yEs in mixed case', 'yEs']] as const)
      test(`${label} is stored yes`, () => expect(readCase('yes_no', cell).stored).toBe(true))
    for (const [label, cell] of [['an Excel FALSE cell', false], ['No', 'No'], ['N', 'N'], ['0', 0], ['false', 'false'], ['n in lower case', 'n']] as const)
      test(`${label} is stored no`, () => expect(readCase('yes_no', cell).stored).toBe(false))
    test("maybe doesn't fit", () => {
      expect(readCase('yes_no', 'maybe')).toEqual({ stored: "doesn't fit", reason: "isn't yes or no" })
    })
  })
})
