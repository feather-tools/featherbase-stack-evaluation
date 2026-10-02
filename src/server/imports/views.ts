// The plan's views of a prepared import: each column's review and the preview. Pure.
import { display } from '../../shared/display'
import { TYPE_LABEL, type ColumnType, type Viewer } from '../../shared/types'
import { fitCount, groupedReasonText, importButton, leftOutText, misfitLine, n, noteView, previewCounts, reasonText, RULE_NOTES, type Problem } from '../../shared/wording'
import { callingCode } from '../cells/phones'
import type { RowOutcome } from '../records'
import type { ResolvedColumn } from './columns'
import type { Prepared } from './prepare'

export type ColumnReview = {
  position: number
  header: string
  skip: boolean
  /** for an existing table: goes into a column, is skipped, or is added as a new column */
  action: 'map' | 'skip' | 'add'
  columnId: number | null
  name: string
  type: ColumnType
  typeLabel: string
  why: string
  required: boolean
  unique: boolean
  key: boolean
  settings: ResolvedColumn['settings']
  reading: ResolvedColumn['reading']
  samples: string[]
  dontFit: number
  total: number
  fitText: string
  misfits: { row: number; value: string; reason: string; text: string }[]
  ruleNotes: string[]
  notes: { kind: string; text: string; action?: string }[]
}

export function columnReviews(p: Prepared, viewer: Viewer, outcomes: RowOutcome[]): ColumnReview[] {
  const { links } = p
  const total = p.dataRows.length
  return p.columns.map((c) => {
    const readings = c.reading?.values ?? []
    const misfits = readings.flatMap((r, i) => (r.kind === 'misfit'
      ? [{ row: p.dataRows[i].rowNumber, value: r.written, reason: reasonText(r.misfit.code, r.misfit.params), text: misfitLine(p.dataRows[i].rowNumber, r.written) }] : []))
    const linkLabel = (id: number) => links[c.choice.settings.linkTableId!]?.labelOf.get(id) ?? String(id)
    const samples = readings.filter((r) => r.kind !== 'blank').slice(0, 3).map((r) =>
      r.kind === 'value'
        ? c.choice.type === 'link' ? linkLabel(r.value as number) : display(r.value, { type: c.choice.type, settings: c.choice.settings }, viewer)
        : r.kind === 'misfit' ? r.written : '')
    // what the table's own rules will do to this column (required, key, unique)
    const key = p.destination.kind === 'existing' ? String(c.choice.columnId) : `new:${c.position}`
    const count = (code: string) => outcomes.reduce((n, o) => n + o.problems.filter((pr) => pr.columnId === key && pr.code === code).length, 0)
    const ruleNotes: string[] = []
    if (!c.choice.skip && (c.choice.required || c.choice.key) && count('blank')) ruleNotes.push(RULE_NOTES.blankRequired(count('blank')))
    if (!c.choice.skip && c.choice.key && count('repeated_in_file')) ruleNotes.push(RULE_NOTES.repeatedKey(count('repeated_in_file')))
    else if (!c.choice.skip && c.choice.unique && count('repeated_in_file')) ruleNotes.push(RULE_NOTES.repeatedValue(count('repeated_in_file')))
    const notes = (c.reading?.notes ?? []).map((note) => noteView(note, callingCode))
    return {
      position: c.position, header: c.header, skip: c.choice.skip, action: c.choice.action, columnId: c.choice.columnId ?? null,
      name: c.choice.name, type: c.choice.type,
      typeLabel: c.choice.type === 'link' ? `Link to ${c.linkTableName ?? '…'}` : TYPE_LABEL[c.choice.type],
      why: c.choice.action === 'map' ? `Goes into ${c.choice.name}`
        : c.choice.action === 'skip' && p.destination.kind === 'existing' ? 'No column of this name'
        : c.choice.type === c.suggestion.type ? c.suggestion.why : `Chosen by you; suggested ${TYPE_LABEL[c.suggestion.type]}`,
      required: c.choice.required, unique: c.choice.unique, key: c.choice.key,
      settings: c.choice.settings, reading: c.choice.reading,
      samples, ruleNotes, dontFit: misfits.length, total, fitText: c.choice.skip ? 'skipped' : fitCount(misfits.length, total), misfits, notes,
    }
  })
}

const TYPING_ABOVE = 1000
const RULE_CODES = new Set<string>(['blank', 'repeated_in_file', 'already_exists', 'key_no_match'])

export type PreviewView = {
  /** what stops the import, when it isn't the destination's own problem */
  problem?: string
  counts: { added: number; updated: number; unchanged: number; toFix: number }
  countsText: string
  leftOut: string | null
  warnings: string[]
  needsTyping: number | null
  grouped: string[]
  button: string
  canImport: boolean
  designVersion: number | null
}

export function previewOf(p: Prepared, outcomes: RowOutcome[]): PreviewView {
  const counts = {
    added: outcomes.filter((o) => o.kind === 'add').length,
    updated: outcomes.filter((o) => o.kind === 'update').length,
    unchanged: outcomes.filter((o) => o.kind === 'unchanged').length,
    toFix: outcomes.filter((o) => o.kind === 'fix').length,
  }
  const groups = new Map<string, { p: Problem; n: number }>()
  for (const o of outcomes) for (const pr of o.problems) {
    const k = `${pr.columnId}|${pr.code}|${JSON.stringify(pr.params ?? {})}`
    const g = groups.get(k)
    if (g) g.n++
    else groups.set(k, { p: pr, n: 1 })
  }
  return {
    counts,
    countsText: previewCounts(counts, p.destination.kind === 'new'),
    leftOut: leftOutText(p.headerRow ? p.headerRow - 1 : 0, p.emptyRows),
    // value problems before the table's rules, as on each row
    grouped: [...groups.values()].sort((a, b) => Number(RULE_CODES.has(a.p.code)) - Number(RULE_CODES.has(b.p.code)))
      .map(({ p: pr, n }) => groupedReasonText(pr.column, pr.code, pr.params, n)),
    button: importButton(counts, p.destination.kind === 'new'),
    ...(p.columnsProblem ?? p.problem ? { problem: p.columnsProblem ?? p.problem } : {}),
    canImport: !p.problem && !p.columnsProblem && !p.destination.problem && !p.mode.needsMatchColumn && p.dataRows.length > 0,
    // Updates can't be undone; a large update needs its count typed (Import the rows)
    warnings: counts.updated ? [`${n(counts.updated)} rows will be updated. Undo can't restore their old values.`] : [],
    needsTyping: counts.updated > TYPING_ABOVE ? counts.updated : null,
    designVersion: p.destination.kind === 'existing' ? p.destination.design.designVersion : null,
  }
}
