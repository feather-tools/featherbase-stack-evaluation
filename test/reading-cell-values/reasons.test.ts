import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor } from '../imports'
import { excelDate, xlsx } from '../files'
import { problemText } from '../../src/shared/wording'
import { readCase } from '../reading'

type Row = [label: string, type: Parameters<typeof readCase>[0], cell: Parameters<typeof readCase>[1], reason: string, rule?: Parameters<typeof readCase>[2]]

// one case per reason of the value types built so far; key, unique, link and blank reasons come with their slices
const CASES: Row[] = [
  ['Text too long', 'text', 'x'.repeat(300), 'is longer than 255 characters'],
  ['Whole number with decimals', 'whole_number', 3.5, 'has decimals'],
  ['Whole number, not a number', 'whole_number', 'n/a', "isn't a whole number"],
  ['Number', 'number', 'twelve', "isn't a number"],
  ['Currency with too many decimals', 'currency', { v: 12.345, z: '"₹"#,##0.00' }, 'has more decimals than ₹ allows', { settings: { currency: 'INR', decimals: 2 } }],
  ['Percent', 'percent', 'n/a', "isn't a percentage"],
  ['Date, Date & time', 'date', 'soon', "isn't a date"],
  ['A date written as text in the other order', 'date', '12/25/2020', "isn't a date in day/month order", { reading: { dateOrder: 'day/month' } }],
  ['Yes/No', 'yes_no', 'maybe', "isn't yes or no"],
  ['Choices', 'single_choice', 'Pune', "isn't one of the options", { settings: { options: ['Chennai'] }, isNew: false }],
  ['Email', 'email', 'kovai@', "isn't an email address"],
  ['URL', 'url', 'not a link', "isn't a web address"],
  ['Phone', 'phone', '12', "isn't a phone number"],
  ['Formula', 'whole_number', { f: 'B2*2' }, 'has no saved value'],
  ['Excel error', 'number', { t: 'e', v: 0x2a }, 'is an Excel error'],
  ['Currency in another currency', 'currency', { v: 50, z: '"$"#,##0.00' }, 'is in $, not ₹', { settings: { currency: 'INR' } }],
]

describe('Reasons a value doesn\'t fit', () => {
  describe('Each reason', () => {
    for (const [label, type, cell, reason, rule] of CASES)
      test(`${label}: "${reason}"`, () => expect(readCase(type, cell, rule)).toEqual({ stored: "doesn't fit", reason }))

    test('the format: "<column>: “<value>” <reason>", or "<column>: <reason>" when blank', () => {
      expect(problemText({ columnId: 1, column: 'Rating', value: 'n/a', code: 'not_whole_number' })).toBe('Rating: “n/a” isn\'t a whole number')
      expect(problemText({ columnId: 2, column: 'Supplier name', code: 'blank' })).toBe('Supplier name: is blank')
    })

    test('grouped in the preview as "<column>: <reason> (<count>)"', async () => {
      const siraj = await person('Siraj')
      const m = await moduleNamed('Purchasing', [siraj])
      const rows = [['Rating', 'Since'], [4, excelDate(2024, 1, 2)], ['n/a', 'soon'], ['n/a', excelDate(2024, 1, 3)], ...Array.from({ length: 20 }, (_, i) => [i, excelDate(2024, 2, i + 1)])]
      const { plan } = await planFor(siraj, 'r.xlsx', xlsx(rows), { startedFromModuleId: m.id })
      expect(plan.preview.grouped).toEqual(["Rating: isn't a whole number (2)", "Since: isn't a date (1)"])
    })
  })
})

describe("Reasons a value doesn't fit", () => {
  test('A row with two bad cells', async () => {
    const { importSuppliers, supplierRows, waitingRow } = await import('../rows-to-fix/helpers')
    const { siraj, tableId, line } = await importSuppliers(supplierRows((r) => { r[16][2] = 'n/a'; r[16][0] = null }), { columns: { '1': { required: true } } })
    expect(line.counts.sentToFix).toBe(1) // counts once
    const { row } = await waitingRow(siraj, tableId, 17)
    expect(row.problemText).toBe("Rating: “n/a” isn't a whole number; Supplier name: is blank")
  })
})
