// Helpers for reading-cell-values tests: real cells (written to a workbook and read back),
// read into a column through the cells interface, and shown through shared/display.
import { readColumn, type ColumnRule, type ReadingDefaults, type SourceCell } from '../src/server/cells'
import { openWorkbook, writeWorkbook, type WriteCell } from '../src/server/spreadsheet'
import { display } from '../src/shared/display'
import type { ColumnType, Stored } from '../src/shared/types'
import { reasonText } from '../src/shared/wording'

export const IST: ReadingDefaults = { timeZone: 'Asia/Kolkata', dateOrder: 'day/month', country: 'IN' }

/** Write values into column A under a header, save as a real workbook, and read the cells back. */
export function cellsOf(values: WriteCell[], bookType: 'xlsx' | 'xls' | 'csv' = 'xlsx'): SourceCell[] {
  const bytes = writeWorkbook([{ name: 'S', rows: [['H'], ...values.map((v) => [v])] }], bookType)
  const grid = openWorkbook({ name: `f.${bookType}`, bytes }).read('S')
  return values.map((_, i) => grid[i + 1]?.[0] ?? { kind: 'blank' })
}

export type Case = { stored: Stored | 'doesn\'t fit'; shown?: string; reason?: string }

/** Read one cell into a column the way an import reads it, returning what is stored and shown. */
export function readCase(type: ColumnType, cell: WriteCell, rule: Partial<ColumnRule> = {}, defaults = IST): Case {
  const cells = cellsOf([cell])
  const r = readColumn(cells, { type, isNew: true, settings: {}, reading: {}, ...rule }, { defaults })
  const v = r.values[0]
  if (v.kind === 'misfit') return { stored: "doesn't fit", reason: reasonText(v.misfit.code, v.misfit.params) }
  if (v.kind === 'blank') return { stored: '' }
  return { stored: v.value, shown: display(v.value, { type, settings: r.settings }, { timeZone: defaults.timeZone, dateOrder: defaults.dateOrder }) }
}

/** Read a whole column (column-wide settings such as date order and options apply). */
export function readAll(type: ColumnType, values: WriteCell[], rule: Partial<ColumnRule> = {}, defaults = IST) {
  const r = readColumn(cellsOf(values), { type, isNew: true, settings: {}, reading: {}, ...rule }, { defaults })
  return {
    settings: r.settings,
    reading: r.reading,
    notes: r.notes,
    cases: r.values.map((v): Case => {
      if (v.kind === 'misfit') return { stored: "doesn't fit", reason: reasonText(v.misfit.code, v.misfit.params) }
      if (v.kind === 'blank') return { stored: '' }
      return { stored: v.value, shown: display(v.value, { type, settings: r.settings }, { timeZone: defaults.timeZone, dateOrder: defaults.dateOrder }) }
    }),
  }
}
