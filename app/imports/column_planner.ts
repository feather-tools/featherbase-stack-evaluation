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
import type { ColumnOverride, ColumnReview } from '#shared/review'
import type { SourceCell } from '#shared/types'
import { memo } from './memo.js'
import type { SheetRow } from './workbook.js'

export type PlannedColumn = {
  position: number
  header: string
  skip: boolean
  /** The key column: always required and unique (Q5). */
  key: boolean
  /** Set when the name I gave clashed with another column's, so " (2)" was added (F5). */
  clashedWith?: string
  why: string
  column: ShapeColumn
  reading: ColumnReading
  reads: CellRead[]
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
  }
}

export function planColumns(input: PlanInput): PlannedColumn[] {
  return uniqueNames(planEach(input))
}

/**
 * Kept columns get names no other kept column has (ignoring letter case):
 * a later clash gets " (2)", " (3)" and so on, as repeated headers do.
 */
function uniqueNames(columns: PlannedColumn[]): PlannedColumn[] {
  const used = new Set<string>()
  return columns.map((planned) => {
    if (planned.skip) return planned
    const wanted = planned.column.name
    let name = wanted
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${wanted} (${n})`
    used.add(name.toLowerCase())
    if (name === wanted) return planned
    return { ...planned, clashedWith: wanted, column: { ...planned.column, name } }
  })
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
      skip: override.skip ?? false,
      why: override.type && override.type !== suggestion.type ? 'Chosen by you' : suggestion.why,
      column: {
        ...base,
        unique: base.unique || key,
        required: base.required || key,
        decimalPlaces: analysis.reading.decimalPlaces,
        currency: analysis.reading.currency,
        options: analysis.reading.options ?? undefined,
      },
      reading: analysis.reading,
      reads: analysis.reads,
      key,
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
      samples.push(read.fits ? formatValue(read.value, planned.column, me) : written)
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
    nameNote: planned.clashedWith ? `Another column is called ${planned.clashedWith}` : null,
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

/** One RowWrite per data row: each kept column's cell, already read. */
export function rowWrites(columns: PlannedColumn[], data: SheetRow[]): RowWrite[] {
  const kept = columns.filter((c) => !c.skip)
  return data.map((row, i) => ({
    ref: row.rowNumber,
    action: 'add',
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
