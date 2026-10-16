import type { ColumnShape } from '#values/types'

/**
 * A column inside a TableShape. `ref` names the column for the life of an
 * operation: "c<id>" for an existing column, "p<file position>" for a column
 * an import is about to create. Physical names exist once the column does.
 */
export type ShapeColumn = ColumnShape & { ref: string; position: number; physical?: string }

/** A table as RecordStore and the importer see it: existing, or planned (id null). */
export type TableShape = {
  id: number | null
  name: string
  moduleId: number
  physical: string | null
  columns: ShapeColumn[]
  keyRef: string | null
  displayRef: string | null
}

/** A column to create. */
export type ColumnSpec = Omit<ShapeColumn, 'id' | 'physical'>
