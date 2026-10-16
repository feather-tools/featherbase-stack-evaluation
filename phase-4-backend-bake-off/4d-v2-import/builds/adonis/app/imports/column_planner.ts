/**
 * The columns of a new table, planned from the file and my choices: the
 * suggested type, the reading, every cell read, and what the review shows.
 * Internal to the importer; results are memoised per upload [R10].
 */
import { decideReading, readCell, suggestType } from '#values/main'
import type {
  CellRead,
  ColumnReading,
  LinkIndex,
  PersonSettings,
  ReadingOverrides,
} from '#values/types'
import type { ShapeColumn, TableShape } from '#tables/types'
import type { RowOutcome, RowWrite } from '#records/record_store'
import { plural } from '#shared/messages'
import { formatValue } from '#shared/display'
import { validTimeZone } from '#shared/person'
import type { ColumnOverride, ColumnReview, ImportMode, MapTarget } from '#shared/review'
import type { SourceCell } from '#shared/types'
import { memo } from './memo.js'
import type { SheetRow } from './workbook.js'
import { columnKey } from './naming.js'

export type PlannedColumn = {
  position: number
  header: string
  skip: boolean
  /** The key column: always required and unique (Q5). */
  key: boolean
  /** Set when the name I gave clashed with another column's, so " (2)" was added (F5). */
  clashedWith?: string
  /** I gave this column its name, so it yields to columns keeping their header. */
  renamed?: boolean
  why: string
  column: ShapeColumn
  reading: ColumnReading
  reads: CellRead[]
  /** For an existing table: the table column it goes into, a new column, or nowhere. */
  mapTo?: MapTarget
  /** A Link column's matched records as they show (H7). */
  linkTitles?: Map<number, string>
}

export type PlanInput = {
  upload: { memo: Map<string, unknown> }
  /** Identifies the rows for memoising: sheet and header row. */
  rowsKey: string
  data: SheetRow[]
  names: string[]
  overrides: Record<string, ColumnOverride>
  me: PersonSettings
  /** Link indexes by linked table id, for columns of type 'link'. */
  links?: Map<number, LinkIndex>
}

function readingOverrides(o: ColumnOverride): ReadingOverrides {
  return {
    decimalPlaces: o.decimalPlaces,
    currency: o.currency,
    dateOrder: o.dateOrder,
    timeZone: validTimeZone(o.timeZone) ?? undefined,
    phoneCountry: o.phoneCountry,
    percentReading: o.percentReading,
    keepAsWritten: o.keepAsWritten,
    timePrecision: o.timePrecision,
  }
}

export function planColumns(input: PlanInput): PlannedColumn[] {
  return uniqueNames(planEach(input))
}

/**
 * The file's columns mapped into an existing table. Each goes into the
 * table column with the same name, ignoring letter case and spaces, unless
 * another file column was mapped there first; otherwise it is skipped. I can
 * map it elsewhere, skip it, or add it as a new column (with the right to
 * change the table's columns; without it, it is skipped). A mapped column
 * reads its cells as that table column does: its type, decimal places,
 * currency and options.
 */
export function planMapping(
  input: PlanInput & { table: TableShape; canAddColumns: boolean }
): PlannedColumn[] {
  const fresh = planEach(input)
  const { table } = input
  const override = (position: number) => input.overrides[String(position)] ?? {}
  const claimed = new Set(
    fresh.map((p) => override(p.position).mapTo).filter((t): t is number => typeof t === 'number')
  )
  const byName = new Map(table.columns.map((c) => [columnKey(c.name), c]))
  const planned = fresh.map((p): PlannedColumn => {
    let target = override(p.position).mapTo
    if (target === undefined) {
      const match = byName.get(columnKey(p.header))
      target = match && !claimed.has(match.id!) ? match.id! : 'skip'
      if (typeof target === 'number') claimed.add(target)
    }
    const column = typeof target === 'number' ? table.columns.find((c) => c.id === target) : null
    if (column) return mappedColumn(input, p, column, table)
    // Adding a column needs the right to change the table's columns.
    if (target === 'add' && input.canAddColumns) {
      // An added column is never the table's key; required and unique stay as I chose.
      return { ...p, skip: false, key: false, mapTo: 'add' }
    }
    return { ...p, skip: true, mapTo: 'skip' }
  })
  return uniqueNames(
    planned,
    table.columns.map((c) => c.name),
    (p) => p.mapTo === 'add'
  )
}

/** A file column read into an existing table column. */
function mappedColumn(
  input: PlanInput,
  fresh: PlannedColumn,
  column: ShapeColumn,
  table: TableShape
): PlannedColumn {
  const index = fresh.position - 1
  const cells: SourceCell[] = memo(input.upload, `${input.rowsKey}|cells|${fresh.position}`, () =>
    input.data.map((row) => row.cells[index] ?? { kind: 'blank' })
  )
  const overrides = readingOverrides(input.overrides[String(fresh.position)] ?? {})
  const readAll = () => {
    const reading = decideReading(cells, column, input.me, overrides)
    const links = column.linkTableId ? input.links?.get(column.linkTableId) : undefined
    return { reading, reads: cells.map((cell) => readCell(cell, column, reading, links)) }
  }
  // The column as it reads cells: what changes the reads, not its names.
  const signature = [column.id, column.type, column.decimalPlaces, column.currency, column.options]
  const analysis =
    column.type === 'link'
      ? readAll()
      : memo(
          input.upload,
          `${input.rowsKey}|mapped|${fresh.position}|${JSON.stringify(signature)}|${JSON.stringify(overrides)}|${JSON.stringify(input.me)}`,
          readAll
        )
  return {
    position: fresh.position,
    header: fresh.header,
    skip: false,
    key: column.ref === table.keyRef,
    why: `The type of ${column.name} in ${table.name}`,
    column,
    reading: analysis.reading,
    reads: analysis.reads,
    mapTo: column.id!,
    ...(column.linkTableId ? { linkTitles: input.links?.get(column.linkTableId)?.titles } : {}),
  }
}

/**
 * Kept columns get names no other kept column has (ignoring letter case):
 * a clash gets " (2)", " (3)" and so on, as repeated headers do, given to
 * a renamed column before one keeping its header, else to the later one.
 * `taken` are names already in use (an existing table's columns), and
 * `renames` picks the columns that may be renamed.
 */
function uniqueNames(
  columns: PlannedColumn[],
  taken: string[] = [],
  renames: (planned: PlannedColumn) => boolean = () => true
): PlannedColumn[] {
  const used = new Set(taken.map((t) => t.toLowerCase()))
  const named = new Map<PlannedColumn, PlannedColumn>()
  // Columns keeping their header claim their names first; a column I renamed
  // into a clash is the one that gets " (2)".
  const order = [...columns.filter((c) => !c.renamed), ...columns.filter((c) => c.renamed)]
  for (const planned of order) {
    if (planned.skip || !renames(planned)) {
      if (!planned.skip) used.add(planned.column.name.toLowerCase())
      named.set(planned, planned)
      continue
    }
    const wanted = planned.column.name
    let name = wanted
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${wanted} (${n})`
    used.add(name.toLowerCase())
    named.set(
      planned,
      name === wanted
        ? planned
        : { ...planned, clashedWith: wanted, column: { ...planned.column, name } }
    )
  }
  return columns.map((c) => named.get(c)!)
}

function planEach(input: PlanInput): PlannedColumn[] {
  return input.names.map((header, index) => {
    const position = index + 1
    const override = input.overrides[String(position)] ?? {}
    const cells: SourceCell[] = memo(input.upload, `${input.rowsKey}|cells|${position}`, () =>
      input.data.map((row) => row.cells[index] ?? { kind: 'blank' })
    )
    const suggestion = memo(
      input.upload,
      `${input.rowsKey}|suggest|${position}|${JSON.stringify(input.me)}`,
      () => suggestType(cells, input.me)
    )
    const type = override.type ?? suggestion.type
    const key = override.key ?? false
    const base: ShapeColumn = {
      ref: `p${position}`,
      position,
      name: (override.name ?? header).trim() || header,
      type,
      required: override.required ?? false,
      unique: override.unique ?? false,
      linkTableId: type === 'link' ? (override.linkTableId ?? null) : null,
    }
    const readAll = () => {
      const reading = decideReading(cells, base, input.me, readingOverrides(override))
      const links = base.linkTableId ? input.links?.get(base.linkTableId) : undefined
      const reads = cells.map((cell) => readCell(cell, base, reading, links))
      return { reading, reads }
    }
    // Link columns read the linked table as it is now, so they are never memoised.
    const analysis =
      type === 'link'
        ? readAll()
        : memo(
            input.upload,
            `${input.rowsKey}|read|${position}|${type}|${JSON.stringify(readingOverrides(override))}|${JSON.stringify(input.me)}`,
            readAll
          )
    return {
      position,
      header,
      renamed: override.name !== undefined && override.name.trim() !== header,
      skip: override.skip ?? false,
      why: override.type && override.type !== suggestion.type ? 'Chosen by you' : suggestion.why,
      column: {
        ...base,
        unique: base.unique || key,
        required: base.required || key,
        decimalPlaces: analysis.reading.decimalPlaces,
        currency: analysis.reading.currency,
        options: analysis.reading.options ?? undefined,
        dateFormat: analysis.reading.dateFormat,
      },
      reading: analysis.reading,
      reads: analysis.reads,
      key,
      ...(base.linkTableId ? { linkTitles: input.links?.get(base.linkTableId)?.titles } : {}),
    }
  })
}

const MISFITS_SHOWN = 100

export function reviewColumn(
  planned: PlannedColumn,
  data: SheetRow[],
  me: PersonSettings
): ColumnReview {
  const total = data.length
  const samples: string[] = []
  const misfits: string[] = []
  let misfitCount = 0
  planned.reads.forEach((read, i) => {
    if (read.fits && read.value === null) return
    // A misfit with nothing written is a formula saved without a value (F9).
    const written = read.fits ? '' : (read.written ?? '(no saved value)')
    if (samples.length < 3) {
      // A matched link shows as its record does, never as a record id (H7).
      const shown =
        read.fits && planned.column.type === 'link'
          ? (planned.linkTitles?.get(Number(read.value)) ?? String(read.value))
          : read.fits
            ? formatValue(read.value, planned.column, me)
            : written
      samples.push(shown)
    }
    if (!read.fits) {
      misfitCount++
      if (misfits.length < MISFITS_SHOWN) misfits.push(`Row ${data[i].rowNumber}: ${written}`)
    }
  })
  const count = (n: number) => n.toLocaleString('en-US')
  return {
    position: planned.position,
    header: planned.header,
    skip: planned.skip,
    ...(planned.mapTo === undefined ? {} : { mapTo: planned.mapTo }),
    name: planned.column.name,
    type: planned.column.type,
    why: planned.why,
    samples,
    fit:
      misfitCount === 0
        ? `all ${count(total)} fit`
        : `${count(misfitCount)} of ${count(total)} don't fit`,
    misfitCount,
    misfits,
    moreMisfits: Math.max(0, misfitCount - misfits.length),
    notes: planned.reading.notes,
    required: planned.column.required,
    unique: planned.column.unique,
    key: planned.key,
    decimalPlaces: planned.reading.decimalPlaces,
    currency: planned.reading.currency,
    timeZone: planned.reading.timeZone,
    dateOrder: planned.reading.dateOrder,
    phoneCountry: planned.reading.phoneCountry,
    linkTableId: planned.column.linkTableId ?? null,
    counts: [],
    nameNote: planned.clashedWith
      ? `Saved as “${planned.column.name}”: another column is called ${planned.clashedWith}.`
      : null,
  }
}

/** The planned new table, for RecordStore.check before it exists. */
export function plannedTable(name: string, moduleId: number, columns: PlannedColumn[]): TableShape {
  const kept = columns.filter((c) => !c.skip)
  const key = kept.find((c) => c.key)
  return {
    id: null,
    name,
    moduleId,
    physical: null,
    columns: kept.map((c) => c.column),
    keyRef: key?.column.ref ?? null,
    displayRef: null,
  }
}

/** An existing table as an import will leave it: its columns, then the columns the import adds. */
export function tableWithAdditions(table: TableShape, columns: PlannedColumn[]): TableShape {
  const added = columns.filter((c) => c.mapTo === 'add').map((c) => c.column)
  return { ...table, columns: [...table.columns, ...added] }
}

const ACTIONS: Record<ImportMode, RowWrite['action']> = {
  add: 'add',
  update: 'update',
  update_and_add: 'add-or-update',
}

/** One RowWrite per data row: each kept column's cell, already read. */
export function rowWrites(
  columns: PlannedColumn[],
  data: SheetRow[],
  mode: ImportMode = 'add',
  matchOn?: string
): RowWrite[] {
  const kept = columns.filter((c) => !c.skip)
  return data.map((row, i) => ({
    ref: row.rowNumber,
    action: ACTIONS[mode],
    ...(matchOn ? { matchOn } : {}),
    cells: new Map(kept.map((c) => [c.column.ref, c.reads[i]])),
  }))
}

/**
 * The table's rules over each column, from RecordStore's outcomes: blanks in
 * a required column and repeated key or unique values.
 */
export function ruleCounts(
  columns: PlannedColumn[],
  outcomes: RowOutcome[]
): Map<string, string[]> {
  const blanks = new Map<string, number>()
  const repeats = new Map<string, number>()
  for (const outcome of outcomes) {
    if (outcome.result !== 'problems') continue
    for (const problem of outcome.problems) {
      const tally =
        problem.reason.code === 'blank'
          ? blanks
          : problem.reason.code === 'repeated_in_file'
            ? repeats
            : null
      tally?.set(problem.column, (tally.get(problem.column) ?? 0) + 1)
    }
  }
  const counts = new Map<string, string[]>()
  for (const planned of columns) {
    const name = planned.column.name
    const lines: string[] = []
    const blank = blanks.get(name)
    if (blank) lines.push(`${blank.toLocaleString('en-US')} blank in a required column`)
    const repeated = repeats.get(name)
    if (repeated) {
      lines.push(
        planned.key
          ? plural(repeated, 'repeated key', 'repeated keys')
          : plural(repeated, 'repeated value', 'repeated values')
      )
    }
    counts.set(planned.column.ref, lines)
  }
  return counts
}

/**
 * A new table's display column, the one its records show as: the one I
 * chose, else the first Text column that isn't the key, else the key, else
 * the first column. A file position; null with no column kept.
 */
export function displayPosition(columns: PlannedColumn[], chosen?: number): number | null {
  const kept = columns.filter((c) => !c.skip)
  if (chosen !== undefined && kept.some((c) => c.position === chosen)) return chosen
  const text = kept.find((c) => c.column.type === 'text' && !c.key)
  return (text ?? kept.find((c) => c.key) ?? kept[0])?.position ?? null
}
