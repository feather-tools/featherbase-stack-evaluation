// Writing workbooks: used by tests to generate their files (tasks.md), and later by
// the Rows to fix export.
import * as XLSX from 'xlsx'

/** A cell to write. A plain string or number is written as-is; an object sets type and format. */
export type WriteCell =
  | string
  | number
  | boolean
  | null
  | undefined
  | { v?: string | number | boolean; t?: 'n' | 's' | 'b' | 'e'; z?: string; f?: string }

export type WriteSheet = { name: string; rows: WriteCell[][]; hidden?: boolean }

export function writeWorkbook(sheets: WriteSheet[], bookType: 'xlsx' | 'xls' | 'csv' = 'xlsx'): Uint8Array {
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws: XLSX.WorkSheet = {}
    let maxC = 0
    s.rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell === null || cell === undefined) return
        const ref = XLSX.utils.encode_cell({ r, c })
        maxC = Math.max(maxC, c)
        if (typeof cell === 'object') {
          const t = cell.t ?? (typeof cell.v === 'number' || cell.v === undefined ? 'n' : typeof cell.v === 'boolean' ? 'b' : 's')
          ws[ref] = { t, ...(cell.v !== undefined ? { v: cell.v } : {}), ...(cell.z ? { z: cell.z } : {}), ...(cell.f ? { f: cell.f } : {}) } as XLSX.CellObject
        } else {
          ws[ref] = { t: typeof cell === 'number' ? 'n' : typeof cell === 'boolean' ? 'b' : 's', v: cell }
        }
      })
    })
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, s.rows.length - 1), c: maxC } })
    XLSX.utils.book_append_sheet(wb, ws, s.name)
  }
  wb.Workbook = { Sheets: sheets.map((s) => ({ Hidden: s.hidden ? 1 : 0 })) }
  if (bookType === 'csv') return new TextEncoder().encode(XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]))
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType, cellStyles: true }))
}
