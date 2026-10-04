import type { HttpContext } from '@adonisjs/core/http'
import { inject } from '@adonisjs/core'
import Module from '#models/module'
import Import from '#models/import'
import DataTable from '#models/data_table'
import ModulePolicy from '#policies/module_policy'
import TablePolicy from '#policies/table_policy'
import { Importer } from '#imports/importer'
import { stalledLine, sweepStalledImports } from '#imports/sweep'
import { ImportHistory } from '#imports/import_history'
import { isQueued } from '#imports/queued'
import ImportPolicy from '#policies/import_policy'
import {
  reviewValidator,
  wizardStartValidator,
  startValidator,
  tableSearchValidator,
  uploadValidator,
} from '#validators/import'
import type { Actor } from '#access/actor'

function actorOf(ctx: HttpContext): Actor {
  return { user: ctx.auth.getUserOrFail(), bouncer: ctx.bouncer }
}

/** The import wizard and an import's page. Thin: validate, authorize, call the Importer. */
@inject()
export default class ImportsController {
  constructor(private importer: Importer) {}

  /** The app's Imports page: every import, for admins. */
  async index(ctx: HttpContext) {
    await ctx.bouncer.with(ImportPolicy).authorize('viewAll')
    return ctx.inertia.render('imports/index', {
      imports: await ImportHistory.lines(actorOf(ctx), 'all'),
    })
  }

  /** The original file, exactly as uploaded. */
  async file(ctx: HttpContext) {
    const { bytes, fileName, contentType } = await ImportHistory.download(
      actorOf(ctx),
      ctx.params.id
    )
    ctx.response.header('content-type', contentType ?? 'application/octet-stream')
    ctx.response.attachment(fileName)
    return ctx.response.send(bytes)
  }

  async importInto(ctx: HttpContext) {
    return ImportHistory.importInto(actorOf(ctx), ctx.params.id)
  }

  async runAgain(ctx: HttpContext) {
    await ImportHistory.runAgain(actorOf(ctx), ctx.params.id)
    if (ctx.request.accepts(['html', 'json']) === 'json') return { running: true }
    return ctx.response.redirect().toRoute('imports.show', { id: ctx.params.id })
  }

  /** What undo will do, before I confirm it. */
  async undoWarning(ctx: HttpContext) {
    return ImportHistory.undoWarning(actorOf(ctx), ctx.params.id)
  }

  async undo(ctx: HttpContext) {
    const { tableRemoved } = await ImportHistory.undo(actorOf(ctx), ctx.params.id)
    return { undone: true, tableRemoved }
  }

  /** The wizard, started from a module. */
  async create({ params, inertia, request }: HttpContext) {
    const module = await Module.findOrFail(params.id)
    // "Import into <table>" opens the wizard on a file I already have.
    const { upload, into } = await request.validateUsing(wizardStartValidator, {
      data: request.qs(),
    })
    return inertia.render('imports/new', {
      module: { id: module.id, name: module.name },
      start: upload && into ? { uploadId: upload, tableId: into } : null,
    })
  }

  async upload(ctx: HttpContext) {
    const { file } = await ctx.request.validateUsing(uploadValidator)
    return this.importer.upload(actorOf(ctx), file)
  }

  async review(ctx: HttpContext) {
    const { step, draft } = await ctx.request.validateUsing(reviewValidator)
    return this.importer.review(actorOf(ctx), draft, step)
  }

  /** "I search for a table": tables I can add to or edit, from every module. */
  async tables(ctx: HttpContext) {
    const { q } = await ctx.request.validateUsing(tableSearchValidator)
    return { tables: await this.importer.findTables(actorOf(ctx), q) }
  }

  async store(ctx: HttpContext) {
    const { draft, confirmUpdates } = await ctx.request.validateUsing(startValidator)
    const importId = await this.importer.start(actorOf(ctx), draft, confirmUpdates)
    return { importId }
  }

  async show({ params, inertia, bouncer, auth }: HttpContext) {
    const actor: Actor = { user: auth.getUserOrFail(), bouncer }
    // An import whose worker died shows as stopped as soon as anyone looks.
    await sweepStalledImports()
    const imp = await Import.query()
      .where('id', params.id)
      .preload('creator')
      .preload('undoer')
      .firstOrFail()
    const table = imp.tableId ? await DataTable.find(imp.tableId) : null
    const allowed = table
      ? await bouncer.with(TablePolicy).allows('view', table)
      : imp.createdBy === auth.user!.id ||
        (await bouncer
          .with(ModulePolicy)
          .allows('createTables', await Module.findOrFail(imp.moduleId)))
    if (!allowed) return inertia.render('errors/not_found', {})
    return inertia.render('imports/show', {
      line: {
        id: imp.id,
        fileName: imp.fileName,
        tableName: imp.tableName,
        tableId: imp.tableId,
        status: imp.status,
        totalRows: imp.totalRows,
        processedRows: imp.processedRows,
        added: imp.added,
        updated: imp.updated,
        unchanged: imp.unchanged,
        sentToFix: imp.sentToFix,
        moreToFix: imp.moreToFix,
        stopReason: imp.stopReason,
        progressNote: imp.progressNote,
        stalled: stalledLine(imp),
        queued: isQueued(imp),
        undone:
          imp.status === 'undone' && imp.undoneAt
            ? { by: imp.undoer?.displayName ?? 'Someone', at: imp.undoneAt.toISO()! }
            : null,
        canRunAgain: await ImportHistory.canRunAgain(actor, imp),
        importInto: await ImportHistory.importIntoOf(actor, imp),
        createdBy: imp.creator.displayName,
        createdAt: imp.createdAt.toISO()!,
      },
    })
  }
}
