// Helpers for imports into an existing table (slice 5).
import { moduleNamed, person, tableNamed, type Person } from '../harness'
import { planFor, recordsByName, runImport } from '../imports'
import { xlsx } from '../files'
import type { ColumnSpec } from '../../src/server/designs'
import type { ImportChoices } from '../../src/server/imports'
import type { Stored } from '../../src/shared/types'
import type { WriteCell } from '../../src/server/spreadsheet'

export const PRODUCT_COLUMNS: ColumnSpec[] = [
  { name: 'Code', type: 'text', key: true },
  { name: 'Name', type: 'text' },
  { name: 'Price', type: 'number' },
  { name: 'Discount', type: 'number' },
  { name: 'City', type: 'text' },
]

/** Products P-101 … P-110: Price 100 + i, Discount i, City Chennai. */
export const tenProducts = () => Array.from({ length: 10 }, (_, i) => ({
  Code: `P-${101 + i}`, Name: `Product ${101 + i}`, Price: String(100 + i), Discount: String(i + 1), City: 'Chennai',
}))

export async function products(rows: Record<string, Stored>[] = tenProducts(), columns = PRODUCT_COLUMNS, name = 'Products', who?: Person) {
  const siraj = who ?? (await person('Siraj'))
  const m = await moduleNamed('Sales', [siraj])
  const table = await tableNamed(siraj, m.id, name, columns, rows)
  return { siraj, m, table }
}

/** Plan an import of rows into an existing table. */
export async function planInto(p: Person, tableId: number, rows: WriteCell[][], choices: Omit<ImportChoices, 'fileId'> = {}, fileName = 'price-list.xlsx') {
  return planFor(p, fileName, xlsx(rows), { destination: { kind: 'existing', tableId }, ...choices })
}

export async function importInto(p: Person, tableId: number, rows: WriteCell[][], choices: Omit<ImportChoices, 'fileId'> = {}, fileName = 'price-list.xlsx') {
  return runImport(p, fileName, xlsx(rows), { destination: { kind: 'existing', tableId }, ...choices })
}

export async function byCode(p: Person, tableId: number) {
  const { rows, table, total } = await recordsByName(p, tableId)
  return { table, total, rows: Object.fromEntries(rows.map((r) => [String(r.Code ?? r.Email ?? r.Name), r])) }
}
