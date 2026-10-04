import { moduleNamed, person, type Person } from '../harness'
import { runImport } from '../imports'
import { xlsx } from '../files'
import type { WriteCell } from '../../src/server/spreadsheet'
import type { ImportChoices } from '../../src/server/imports'

/** The 40-row supplier sheet: Supplier name, Code, Rating; spreadsheet row r is rows[r - 1]. */
export function supplierRows(edit: (rows: WriteCell[][]) => void = () => {}): WriteCell[][] {
  const rows: WriteCell[][] = [['Supplier name', 'Code', 'Rating']]
  for (let i = 1; i <= 40; i++) rows.push([`Supplier ${i}`, `SUP-${String(i).padStart(3, '0')}`, (i % 5) + 1])
  edit(rows)
  return rows
}

/** Import a sheet into a new table "Suppliers" in Purchasing, as Siraj. */
export async function importSuppliers(rows: WriteCell[][], choices: Omit<ImportChoices, 'fileId'> = {}, who?: Person, fileName = 'suppliers.xlsx') {
  const siraj = who ?? (await person('Siraj'))
  const m = await moduleNamed('Purchasing', [siraj])
  const { line, plan, importId } = await runImport(siraj, fileName, xlsx(rows), { startedFromModuleId: m.id, destination: { kind: 'new', name: 'Suppliers' }, ...choices })
  return { siraj, m, line, plan, importId, tableId: line.tableId! }
}

export async function rowsToFix(p: Person, tableId: number, query: { importId?: number; problem?: string; status?: 'open' | 'discarded' | 'added' | 'updated'; assignee?: string } = {}) {
  const { data, error } = await p.api.api.tables({ tableId })['rows-to-fix'].get({ query })
  if (error) throw new Error(JSON.stringify(error.value))
  return data
}

/** The waiting row for a spreadsheet row number. */
export async function waitingRow(p: Person, tableId: number, rowNumber: number) {
  const view = await rowsToFix(p, tableId, { status: undefined })
  const row = view.rows.find((r) => r.rowNumber === rowNumber)
  if (!row) throw new Error(`no waiting row ${rowNumber}`)
  return { row, view }
}

export const columnId = (view: { columns: { id: number; name: string }[] }, name: string) => String(view.columns.find((c) => c.name === name)!.id)
