import { describe, expect, test } from 'bun:test'
import { moduleNamed, person } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { xlsx } from '../files'
import { readCase } from '../reading'

describe('Text', () => {
  describe('Each Text case', () => {
    test('Text: 00042 is stored "00042"', () => {
      expect(readCase('text', '00042').stored).toBe('00042')
    })
    test('Text: "  Acme Traders " is stored "Acme Traders"', () => {
      expect(readCase('text', '  Acme Traders ').stored).toBe('Acme Traders')
    })
    test('Text: a number cell 42 formatted as 00042 is stored "00042"', () => {
      expect(readCase('text', { v: 42, z: '00000' }).stored).toBe('00042')
    })
    test("Text: a value holding a null character doesn't fit", () => {
      expect(readCase('text', 'Acme\u0000Traders')).toEqual({ stored: "doesn't fit", reason: "has a character that can't be stored" })
    })
    test("Text: 300 characters doesn't fit", () => {
      expect(readCase('text', 'x'.repeat(300))).toEqual({ stored: "doesn't fit", reason: 'is longer than 255 characters' })
    })
    test('Long text: "  Main road " is stored "  Main road "', () => {
      expect(readCase('long_text', '  Main road ').stored).toBe('  Main road ')
    })
    test('Long text: two lines, "Main road" and "Chennai", are stored as the two lines', () => {
      expect(readCase('long_text', 'Main road\nChennai').stored).toBe('Main road\nChennai')
    })
  })

  const twelveWithSpaces = () => {
    const rows: (string | number)[][] = [['Supplier name', 'City']]
    for (let i = 1; i <= 20; i++) rows.push([i <= 12 ? `  Supplier ${i} ` : `Supplier ${i}`, ` City ${i} `])
    return xlsx(rows)
  }

  test("I'm told about trimmed spaces", async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { plan } = await planFor(siraj, 'suppliers.xlsx', twelveWithSpaces(), { startedFromModuleId: m.id })
    const name = plan.columns.find((c) => c.name === 'Supplier name')!
    expect(name.notes).toContainEqual({ kind: 'trimmed', text: '12 values had spaces around them; trimmed', action: 'Keep them' })
  })

  test('I keep the spaces', async () => {
    const siraj = await person('Siraj')
    const m = await moduleNamed('Purchasing', [siraj])
    const { line } = await runImport(siraj, 'suppliers.xlsx', twelveWithSpaces(), {
      startedFromModuleId: m.id, columns: { '1': { reading: { keepSpaces: true } } },
    })
    const { rows } = await recordsByName(siraj, line.tableId!)
    expect(rows.filter((r) => r['Supplier name'] !== String(r['Supplier name']).trim())).toHaveLength(12)
    expect(rows[0]['Supplier name']).toBe('  Supplier 1 ')
    expect(rows.every((r) => r.City === String(r.City).trim())).toBe(true) // other columns are still trimmed
  })
})
