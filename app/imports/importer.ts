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
import type { ImportDraft, Review, ReviewStep } from '#shared/review'
import { REVIEW_STEPS } from '#shared/review'
import { plural } from '#shared/messages'
import type { PersonSettings } from '#shared/types'
import { parsedUpload } from './parsed_upload.js'
import { discardUpload, keepUpload, storeUpload } from './uploads.js'
import { cellText, columnNames, guessHeaderRow, splitRows } from './header_finder.js'
import { tableNameFromFile } from './naming.js'
import { personSettings } from './person.js'
import {
  planColumns,
  plannedTable,
  reviewColumn,
  rowWrites,
  type PlannedColumn,
} from './column_planner.js'
import { ImportBlocked } from './exceptions.js'
import { ImportRunner } from './runner.js'

export const ROW_LIMIT = 50_000

type Plan = {
  review: Review
  me: PersonSettings
  sheet: string
  headerRow: number | null
  dataRows: number
  columns?: PlannedColumn[]
  outcomes?: RowOutcome[]
}

const atLeast = (step: ReviewStep, wanted: ReviewStep) =>
  REVIEW_STEPS.indexOf(step) >= REVIEW_STEPS.indexOf(wanted)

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
   * Start an import: re-review, refuse anything that blocks, keep the file
   * and the choices, and hand the run to the worker. Returns at once.
   */
  async start(actor: Actor, draft: ImportDraft): Promise<number> {
    const plan = await this.plan(actor, draft, 'preview')
    const { review } = plan
    if (review.blockers.length) throw new ImportBlocked(review.blockers[0])
    const destination = review.destination!
    const module = await Module.findOrFail(destination.moduleId)
    await actor.bouncer.with(ModulePolicy).authorize('createTables', module)

    const failing = plan.outcomes!.filter((o) => o.result === 'problems').map((o) => o.ref)
    const preview = review.preview!
    const imp = await db.transaction(async (trx) => {
      const created = await Import.create(
        {
          destination: 'new',
          moduleId: module.id,
          tableName: destination.name,
          createdTable: false,
          fileName: review.file.fileName,
          originalFileKey: 'pending',
          contentType: null,
          fileSize: 0,
          sheet: review.file.format === 'csv' ? null : plan.sheet,
          headerRow: plan.headerRow,
          mode: 'add',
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
          action: c.skip ? ('skipped' as const) : ('added' as const),
          name: c.column.name,
          type: c.column.type,
          required: c.column.required,
          unique: c.column.unique,
          key: c.key,
          decimalPlaces: c.reading.decimalPlaces,
          currency: c.reading.currency,
          dateOrder: c.reading.dateOrder,
          timeZone: c.reading.timeZone,
          phoneCountry: c.reading.phoneCountry,
          percentReading: c.reading.percentReading,
          keptAsWritten: c.reading.keepAsWritten,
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
    await ImportJob.dispatch({ importId: imp.id }).dedup({ id: `import:${imp.id}` })
    return imp.id
  }

  /** The run, in the worker (design.md §2.3 "Inside run"). */
  run(importId: number) {
    return this.runner.run(importId)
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
    const { header, data, width } = splitRows(rows, headerRow)
    const blockers: string[] = []
    if (data.length > ROW_LIMIT) {
      blockers.push(
        `This sheet has ${data.length.toLocaleString('en-US')} rows; the limit is ${ROW_LIMIT.toLocaleString('en-US')} per import.`
      )
    }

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
      modules: await Promise.all(
        modules.map(async (m) => ({
          id: m.id,
          name: m.name,
          canCreateTables: await policy.allows('createTables', m),
        }))
      ),
    }
    const plan: Plan = { review, me, sheet, headerRow, dataRows: data.length }
    if (!atLeast(step, 'destination')) return plan

    const moduleId = draft.destination?.moduleId ?? draft.moduleId
    const module = modules.find((m) => m.id === moduleId) ?? modules[0]
    const name = draft.destination?.name?.trim() || tableNameFromFile(upload.info.fileName)
    review.destination = { kind: 'new', moduleId: module.id, moduleName: module.name, name }
    if (!atLeast(step, 'columns')) return plan

    const columns = planColumns({
      upload,
      rowsKey: `${sheet}|${headerRow}`,
      data,
      names: columnNames(header, width),
      overrides: draft.columns ?? {},
      me,
    })
    review.columns = columns.map((c) => reviewColumn(c, data, me))
    plan.columns = columns
    if (!atLeast(step, 'preview')) return plan

    const outcomes = await RecordStore.for(plannedTable(name, module.id, columns)).check(
      rowWrites(columns, data)
    )
    plan.outcomes = outcomes
    const toFix = outcomes.filter((o) => o.result === 'problems').length
    const added = outcomes.length - toFix
    if (toFix > 0) {
      // Rows to fix arrive in slice 4; until then nothing that doesn't fit may be lost.
      blockers.push(
        `${plural(toFix, 'row doesn’t', 'rows don’t')} fit yet; fix them in the file first.`
      )
    }
    review.preview = {
      added,
      updated: 0,
      unchanged: 0,
      toFix,
      headline: `${added.toLocaleString('en-US')} will be added`,
      groups: [],
      button: `Import ${plural(added, 'row', 'rows')}`,
    }
    return plan
  }
}
