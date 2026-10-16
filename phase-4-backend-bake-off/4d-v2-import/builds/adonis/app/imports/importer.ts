/**
 * Importer: the import pipeline (design.md §2.3). Callers see four methods;
 * parse, header, destination, map, check and preview stay inside. The review
 * and the real run use the same planning code.
 */
import { inject } from '@adonisjs/core'
import db from '@adonisjs/lucid/services/db'
import type { MultipartFile } from '@adonisjs/core/bodyparser'
import Module from '#models/module'
import Import from '#models/import'
import ImportColumn from '#models/import_column'
import ModulePolicy from '#policies/module_policy'
import ImportJob from '#jobs/import_job'
import type { Actor } from '#access/actor'
import { RecordStore, type RowOutcome } from '#records/record_store'
import type { ImportDraft, ImportMode, PreviewReview, Review, ReviewStep } from '#shared/review'
import { REVIEW_STEPS } from '#shared/review'
import { columnGone, plural, problemGroup } from '#shared/messages'
import type { PersonSettings } from '#shared/types'
import { forgetUpload, parsedUpload } from './parsed_upload.js'
import { memo } from './memo.js'
import { discardUpload, keepUpload, storeUpload } from './uploads.js'
import { cellText, columnNames, guessHeaderRow, splitRows } from './header_finder.js'
import { tableNameFromFile } from './naming.js'
import { canFill, rankDestinations, searchTables, tableNamed } from './destination_ranker.js'
import DataTable from '#models/data_table'
import { personSettings } from './person.js'
import {
  planColumns,
  planMapping,
  plannedTable,
  reviewColumn,
  rowWrites,
  ruleCounts,
  tableWithAdditions,
  displayPosition,
  type PlannedColumn,
} from './column_planner.js'
import { TableCatalog } from '#tables/table_catalog'
import type { ShapeColumn, TableShape } from '#tables/types'
import { chooseMode } from './modes.js'
import { loadLinkIndexes } from '#records/link_index'
import TablePolicy from '#policies/table_policy'
import { ImportBlocked } from './exceptions.js'
import { ImportRunner } from './runner.js'

export const ROW_LIMIT = 50_000
/** More updates than this need the count typed before the import starts. */
export const LARGE_UPDATE = 1000
/** Table and column names hold at most 100 characters. */
const NAME_LIMIT = 100

type Plan = {
  review: Review
  me: PersonSettings
  sheet: string
  headerRow: number | null
  dataRows: number
  columns?: PlannedColumn[]
  /** The table the rows go into: planned (new), or existing with the columns the import adds. */
  table?: TableShape
  mode: ImportMode
  /** The column rows match on, for an update. */
  matchOn: ShapeColumn | null
  /**
   * What Import refuses with although the review could fall back: a mode or
   * an added column that needs a right I no longer have (H1, V6).
   */
  refusals: string[]
  outcomes?: RowOutcome[]
}

const atLeast = (step: ReviewStep, wanted: ReviewStep) =>
  REVIEW_STEPS.indexOf(step) >= REVIEW_STEPS.indexOf(wanted)

const n = (count: number) => count.toLocaleString('en-US')

/** Q9: "Rows 1–2 above the header and 3 empty rows are not imported", and its variants. */
export function leftOutText(aboveHeader: number, emptyRows: number): string | undefined {
  const above =
    aboveHeader === 0
      ? null
      : aboveHeader === 1
        ? 'Row 1 above the header'
        : `Rows 1–${aboveHeader} above the header`
  const empty = emptyRows === 0 ? null : plural(emptyRows, 'empty row', 'empty rows')
  if (!above && !empty) return undefined
  const parts = [above, empty].filter(Boolean).join(' and ')
  const many = (aboveHeader > 1 ? 2 : aboveHeader) + emptyRows > 1
  return `${parts} ${many ? 'are' : 'is'} not imported`
}

/** Reasons that come from the table's rules rather than from reading a value. */
const RULE_REASONS = new Set(['blank', 'repeated_in_file', 'already_exists', 'key_no_match'])

/** The preview's counts, grouped reasons and button, as the spec words them. */
function previewText(
  outcomes: RowOutcome[],
  context: { aboveHeader: number; emptyRows: number; existing: boolean }
): PreviewReview {
  const count = (result: RowOutcome['result']) => outcomes.filter((o) => o.result === result).length
  const added = count('added')
  const updated = count('updated')
  const unchanged = count('unchanged')
  const toFix = count('problems')
  // Value problems first, then the table's rules, each in order of first appearance (G6, V5).
  const groups = new Map<string, { count: number; rule: boolean }>()
  for (const outcome of outcomes) {
    if (outcome.result !== 'problems') continue
    for (const problem of outcome.problems) {
      const group = problemGroup(problem)
      const seen = groups.get(group)
      if (seen) seen.count++
      else groups.set(group, { count: 1, rule: RULE_REASONS.has(problem.reason.code) })
    }
  }
  const ordered = [...groups].sort(([, a], [, b]) => Number(a.rule) - Number(b.rule))
  const fitting = added + updated + unchanged
  const noneFit = fitting === 0 && toFix > 0
  const parts = [
    added || (!updated && !unchanged && !toFix) ? `${n(added)} will be added` : null,
    updated ? `${n(updated)} will be updated` : null,
    unchanged ? `${n(unchanged)} unchanged` : null,
    toFix ? `${n(toFix)} will go to Rows to fix` : null,
  ].filter(Boolean)
  return {
    added,
    updated,
    unchanged,
    toFix,
    headline: !noneFit
      ? parts.join(' · ')
      : context.existing
        ? `No rows would be added or updated; all ${n(toFix)} would go to Rows to fix.`
        : `No rows would be added; all ${n(toFix)} would go to Rows to fix.`,
    groups: ordered.map(([group, { count: times }]) => `${group} (${n(times)})`),
    leftOut: leftOutText(context.aboveHeader, context.emptyRows),
    ...(updated > LARGE_UPDATE ? { confirmUpdates: updated } : {}),
    ...(updated
      ? {
          undoNote: `${plural(updated, 'row', 'rows')} will be updated. Undo can't restore their old values.`,
        }
      : {}),
    // Q21: with no row fitting an existing table, the button says what it does.
    // The button counts the rows that will be added or updated.
    button: !noneFit
      ? `Import ${plural(added + updated, 'row', 'rows')}`
      : context.existing
        ? `Send ${plural(toFix, 'row', 'rows')} to Rows to fix`
        : `Create the table and send ${n(toFix)} rows to Rows to fix`,
  }
}

/** Tables a column can link to: those I can view, outside the trash. */
async function linkTargets(actor: Actor) {
  const tables = await DataTable.query().whereNull('deleted_at').preload('module').orderBy('name')
  const policy = actor.bouncer.with(TablePolicy)
  const out = []
  for (const t of tables) {
    if (await policy.allows('view', t))
      out.push({ id: t.id, name: t.name, moduleName: t.module.name })
  }
  return out
}

@inject()
export class Importer {
  constructor(private runner: ImportRunner) {}

  /** Keep the file until Import is pressed; nothing is written to the database. */
  /** Keep the file and parse it at once, so a file that isn't a spreadsheet is refused on upload. */
  async upload(actor: Actor, file: MultipartFile) {
    const stored = await storeUpload(actor.user.id, file)
    try {
      await parsedUpload(actor.user.id, stored.uploadId)
    } catch (error) {
      await discardUpload(actor.user.id, stored.uploadId)
      throw error
    }
    return stored
  }

  /** Everything the wizard shows up to `step`, from the file and my choices. */
  async review(actor: Actor, draft: ImportDraft, step: ReviewStep): Promise<Review> {
    const plan = await this.plan(actor, draft, step)
    return plan.review
  }

  /**
   * Start an import: re-review, refuse anything that blocks (and more than
   * 1,000 updates unless I typed their number), keep the file
   * and the choices, and hand the run to the worker. Returns at once.
   */
  async start(actor: Actor, draft: ImportDraft, confirmUpdates?: string): Promise<number> {
    const plan = await this.plan(actor, draft, 'preview')
    const { review } = plan
    if (review.blockers.length) throw new ImportBlocked(review.blockers[0])
    if (plan.refusals.length) throw new ImportBlocked(plan.refusals[0])
    const mustType = review.preview!.confirmUpdates
    if (mustType !== undefined && confirmUpdates?.replaceAll(',', '').trim() !== String(mustType)) {
      throw new ImportBlocked(`Type ${mustType} to update ${n(mustType)} rows.`)
    }
    const destination = review.destination
    if (!destination) throw new ImportBlocked('Choose where the rows go.')
    let into: { tableId: number | null; moduleId: number; tableName: string }
    if (destination.kind === 'new') {
      const module = await Module.findOrFail(destination.moduleId)
      await actor.bouncer.with(ModulePolicy).authorize('createTables', module)
      into = { tableId: null, moduleId: module.id, tableName: destination.name }
    } else {
      const table = await DataTable.findOrFail(destination.tableId)
      if (!(await canFill(actor, table))) {
        throw new ImportBlocked('You can’t add or edit records in that table.')
      }
      into = { tableId: table.id, moduleId: table.moduleId, tableName: table.name }
    }

    const failing = plan.outcomes!.filter((o) => o.result === 'problems').map((o) => o.ref)
    const preview = review.preview!
    const imp = await db.transaction(async (trx) => {
      const created = await Import.create(
        {
          destination: destination.kind,
          tableId: into.tableId,
          moduleId: into.moduleId,
          tableName: into.tableName,
          createdTable: false,
          fileName: review.file.fileName,
          originalFileKey: 'pending',
          contentType: null,
          fileSize: 0,
          sheet: review.file.format === 'csv' ? null : plan.sheet,
          headerRow: plan.headerRow,
          mode: plan.mode,
          matchColumnId: plan.matchOn?.id ?? null,
          displayPosition: review.displayColumn ?? null,
          status: 'importing',
          personSettings: plan.me,
          previewCounts: {
            added: preview.added,
            updated: preview.updated,
            unchanged: preview.unchanged,
            toFix: preview.toFix,
          },
          previewFailingRows: failing,
          totalRows: plan.dataRows,
          createdBy: actor.user.id,
        },
        { client: trx }
      )
      await ImportColumn.createMany(
        plan.columns!.map((c) => ({
          importId: created.id,
          position: c.position,
          header: c.header,
          action: c.skip
            ? ('skipped' as const)
            : typeof c.mapTo === 'number'
              ? ('mapped' as const)
              : ('added' as const),
          // A mapped column keeps its id and its type at the time, so the run
          // can tell when it was removed or retyped since [R3].
          columnId: typeof c.mapTo === 'number' ? c.mapTo : null,
          name: c.column.name,
          type: c.column.type,
          required: c.column.required,
          unique: c.column.unique,
          key: c.key,
          linkToTableId: c.column.linkTableId ?? null,
          decimalPlaces: c.reading.decimalPlaces,
          currency: c.reading.currency,
          dateOrder: c.reading.dateOrder,
          timeZone: c.reading.timeZone,
          phoneCountry: c.reading.phoneCountry,
          percentReading: c.reading.percentReading,
          keptAsWritten: c.reading.keepAsWritten,
          timePrecision: draft.columns?.[String(c.position)]?.timePrecision ?? null,
        })),
        { client: trx }
      )
      const upload = await parsedUpload(actor.user.id, draft.uploadId)
      created.originalFileKey = await keepUpload(actor.user.id, draft.uploadId, created.id)
      created.contentType = upload.info.contentType
      created.fileSize = upload.info.size
      created.useTransaction(trx)
      await created.save()
      return created
    })
    await forgetUpload(actor.user.id, draft.uploadId)
    await ImportJob.dispatch({ importId: imp.id, attempt: 1 }).dedup({ id: `import:${imp.id}:1` })
    return imp.id
  }

  /** The run, in the worker (design.md §2.3 "Inside run"). */
  run(importId: number) {
    return this.runner.run(importId)
  }

  /** Tables I could import into, for "I search for a table". */
  findTables(actor: Actor, text: string) {
    return searchTables(actor, text)
  }

  /**
   * The destination: what I chose, else the best existing table (at least
   * half of the file's columns match), else a new table named from the file
   * in the module I started from. Fills review.destination, candidates,
   * nameTakenBy and blockers.
   */
  private async chooseDestination(
    actor: Actor,
    draft: ImportDraft,
    fileColumns: string[],
    fileName: string,
    review: Review
  ): Promise<
    { kind: 'new'; name: string; moduleId: number } | { kind: 'existing'; tableId: number }
  > {
    const fileTableName = tableNameFromFile(fileName)
    review.candidates = await rankDestinations(actor, fileColumns, fileTableName, draft.moduleId)
    const chosen = draft.destination
    const existingId =
      chosen?.kind === 'existing' ? chosen.tableId : chosen ? undefined : review.candidates[0]?.id
    if (existingId !== undefined) {
      const table = await DataTable.query()
        .where('id', existingId)
        .whereNull('deleted_at')
        .preload('module')
        .first()
      if (table && (await canFill(actor, table))) {
        review.destination = {
          kind: 'existing',
          tableId: table.id,
          tableName: table.name,
          moduleName: table.module.name,
        }
        return { kind: 'existing', tableId: table.id }
      }
      review.blockers.push('You can’t add or edit records in that table.')
    }
    const wanted = chosen?.kind === 'new' ? chosen : undefined
    const moduleId = wanted?.moduleId ?? draft.moduleId
    // A module that doesn't exist is a 404, never another module (G5).
    const module =
      review.modules.find((m) => m.id === moduleId) ?? (await Module.findOrFail(moduleId))
    const name = wanted?.name?.trim() || fileTableName
    review.destination = { kind: 'new', moduleId: module.id, moduleName: module.name, name }
    if (!review.modules.find((m) => m.id === module.id)?.canCreateTables) {
      review.blockers.push(`You can’t create tables in ${module.name}.`)
    }
    if (name.length > NAME_LIMIT) {
      review.blockers.push(`The table name is longer than ${NAME_LIMIT} characters. Rename it.`)
    }
    const taken = await tableNamed(module.id, name)
    if (taken) {
      review.blockers.push(`${module.name} already has a table called ${taken.name}.`)
      review.nameTakenBy = {
        id: taken.id,
        name: taken.name,
        canImportInto: await canFill(actor, taken),
      }
    }
    return { kind: 'new', name, moduleId: module.id }
  }

  private async plan(actor: Actor, draft: ImportDraft, step: ReviewStep): Promise<Plan> {
    const me = personSettings(actor.user, draft.browser)
    const upload = await parsedUpload(actor.user.id, draft.uploadId)
    const { workbook } = upload
    const sheet =
      draft.sheet && workbook.sheets.some((s) => s.name === draft.sheet)
        ? draft.sheet
        : workbook.defaultSheet
    const rows = workbook.rows(sheet)
    const headerRow = draft.headerRow === undefined ? guessHeaderRow(rows) : draft.headerRow
    const { header, data, width, aboveHeader, emptyRows } = splitRows(rows, headerRow)
    const blockers: string[] = []
    const lastRow = rows.at(-1)?.rowNumber ?? 0
    if (headerRow !== null && headerRow > lastRow) {
      blockers.push(`The sheet has no row ${headerRow}; its last row is ${lastRow}.`)
    }
    if (data.length > ROW_LIMIT) {
      blockers.push(
        `This sheet has ${data.length.toLocaleString('en-US')} rows; the limit is ${ROW_LIMIT.toLocaleString('en-US')} per import.`
      )
    }

    // The module the import was started from must exist (F9: no silent fallback).
    await Module.findOrFail(draft.moduleId)
    const modules = await Module.query().orderBy('name')
    const policy = actor.bouncer.with(ModulePolicy)
    const review: Review = {
      revision: draft.revision,
      step,
      file: { uploadId: draft.uploadId, fileName: upload.info.fileName, format: workbook.format },
      sheets: workbook.sheets,
      sheet,
      askSheet: workbook.sheets.length > 1,
      firstRows: rows.slice(0, 10).map((r) => ({
        rowNumber: r.rowNumber,
        cells: Array.from({ length: width }, (_, i) => cellText(r.cells[i])),
      })),
      headerRow,
      blockers,
      candidates: [],
      linkTargets: [],
      modules: await Promise.all(
        modules.map(async (m) => ({
          id: m.id,
          name: m.name,
          canCreateTables: await policy.allows('createTables', m),
        }))
      ),
    }
    const plan: Plan = {
      review,
      me,
      sheet,
      headerRow,
      dataRows: data.length,
      mode: 'add',
      matchOn: null,
      refusals: [],
    }
    if (!atLeast(step, 'destination')) return plan

    const names = columnNames(header, width)
    const destination = await this.chooseDestination(
      actor,
      draft,
      names,
      upload.info.fileName,
      review
    )
    if (!atLeast(step, 'columns')) return plan

    review.linkTargets = await linkTargets(actor)
    const overrides = draft.columns ?? {}
    const linked = Object.values(overrides)
      .filter((o) => o.type === 'link' && o.linkTableId !== undefined)
      .map((o) => o.linkTableId!)
    if (linked.some((id) => !review.linkTargets.some((t) => t.id === id))) {
      blockers.push('Choose a table you can view to link to.')
    }
    const viewable = linked.filter((id) => review.linkTargets.some((t) => t.id === id))
    const planInput = { upload, rowsKey: `${sheet}|${headerRow}`, data, names, overrides, me }

    let columns: PlannedColumn[]
    let table: TableShape
    let checkKey: string
    if (destination.kind === 'existing') {
      const dataTable = await DataTable.findOrFail(destination.tableId)
      const shape = await TableCatalog.shape(dataTable)
      // A column I mapped into that has been removed since: start again.
      for (const [position, chosen] of Object.entries(overrides)) {
        if (typeof chosen.mapTo !== 'number') continue
        if (shape.columns.some((c) => c.id === chosen.mapTo)) continue
        const gone = chosen.mapToName ?? names[Number(position) - 1]
        blockers.push(columnGone(gone, shape.name))
      }
      const linkedFromTable = shape.columns
        .filter((c) => c.type === 'link' && c.linkTableId)
        .map((c) => c.linkTableId!)
      const tables = actor.bouncer.with(TablePolicy)
      const canAddColumns = await tables.allows('changeColumns', dataTable)
      columns = planMapping({
        ...planInput,
        table: shape,
        canAddColumns,
        links: await loadLinkIndexes([...viewable, ...linkedFromTable]),
      })
      table = tableWithAdditions(shape, columns)
      const mapped = new Set(columns.map((c) => c.mapTo).filter((t) => typeof t === 'number'))
      review.table = {
        columns: shape.columns.map((c) => ({
          id: c.id!,
          name: c.name,
          type: c.type,
          required: c.required,
          key: c.ref === shape.keyRef,
        })),
        missing: shape.columns.filter((c) => !mapped.has(c.id!)).map((c) => c.name),
        canAddColumns,
      }
      for (const column of shape.columns) {
        const into = columns.filter((c) => c.mapTo === column.id)
        if (into.length > 1) {
          blockers.push(
            `${into.map((c) => c.header).join(' and ')} both go into ${column.name}. Skip one, or map it elsewhere.`
          )
        }
      }
      const choice = chooseMode(draft, shape, columns, {
        add: await tables.allows('addRecords', dataTable),
        edit: await tables.allows('editRecords', dataTable),
      })
      review.modes = choice.modes
      blockers.push(...choice.blockers)
      plan.mode = choice.mode
      plan.matchOn = choice.matchOn
      if (choice.refused) plan.refusals.push(choice.refused)
      const addsRefused = Object.values(overrides).some((o) => o.mapTo === 'add') && !canAddColumns
      if (addsRefused) plan.refusals.push(`You can’t change the columns of ${shape.name}.`)
      checkKey = `existing|${shape.id}|${dataTable.schemaVersion}|${choice.matchOn?.ref}`
    } else {
      const { name, moduleId } = destination
      columns = planColumns({ ...planInput, links: await loadLinkIndexes(viewable) })
      table = plannedTable(name, moduleId, columns)
      review.displayColumn = displayPosition(columns, draft.displayColumn)
      checkKey = `new|${moduleId}|${name}`
    }
    if (columns.some((c) => !c.skip && c.column.type === 'link' && !c.column.linkTableId)) {
      blockers.push('Choose the table each link column links to.')
    }
    const named = columns.filter((x) => !x.skip && typeof x.mapTo !== 'number')
    for (const c of named.filter((x) => x.column.name.length > NAME_LIMIT)) {
      blockers.push(
        `The column name “${c.column.name}” is longer than ${NAME_LIMIT} characters. Rename it.`
      )
    }
    plan.columns = columns
    plan.table = table

    // The table's rules (required, key, unique) are checked here too, so each
    // column can show its counts; it only reads (design.md §2.4).
    // Memoised per draft, so pressing Import doesn't check every row again (F8);
    // not when a link column reads another table, which can change between requests.
    const { mode, matchOn } = plan
    const check = () => RecordStore.for(table).check(rowWrites(columns, data, mode, matchOn?.ref))
    const outcomes = columns.some((c) => !c.skip && c.column.type === 'link')
      ? await check()
      : await memo(
          upload,
          `check|${sheet}|${headerRow}|${checkKey}|${mode}|${JSON.stringify(overrides)}|${JSON.stringify(me)}`,
          check
        )
    const counts = ruleCounts(columns, outcomes)
    review.columns = columns.map((c) => ({
      ...reviewColumn(c, data, me),
      counts: counts.get(c.column.ref) ?? [],
    }))
    if (!atLeast(step, 'preview')) return plan
    plan.outcomes = outcomes
    review.preview = previewText(outcomes, {
      aboveHeader,
      emptyRows,
      existing: destination.kind === 'existing',
    })
    return plan
  }
}
