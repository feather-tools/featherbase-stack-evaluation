import { and, desc, eq, sql, TransactionRollbackError } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { fieldTypes, registry, validTimeZone } from '../../shared/field-types'
import { authGuard } from '../auth'
import { Id, idParams } from '../contract'
import type { Db } from '../db'
import { recordComments, recordFiles, recordHistory, tableModules, users, viewSettings } from '../schema'
import { exactJson, isObject, notAnObject } from './exact-json'
import { addColumn, changeColumn, createTable, moveColumn, mustLoad, removeColumn, renameColumn, setTitleColumn, TableError } from './ddl'
import { checkRowCount, importRows, isImportable } from './import'
import { findTableByPath, listTables, loadTable, type TableMeta } from './meta'
import { createRecord, deleteRecord, type Filter, getRecord, listRecords, type Sort, updateRecord } from './records'

// The routes for tables people create (change 07): managing tables and
// columns, and the generic record API every table gets.

const FieldTypeSchema = t.UnionEnum(fieldTypes, { default: undefined, error: 'Unknown column type' })
const Settings = t.Object(
	{
		options: t.Optional(t.Array(t.Object({ value: t.String(), colour: t.Optional(t.String()) }))),
		currency: t.Optional(t.String()),
		linkTableId: t.Optional(Id())
	},
	{ description: 'Choice options and colours; currency symbol; the linked table' }
)
const ColumnSpec = t.Object({
	name: t.String({ description: 'Shown to people; the database name is made from it' }),
	type: FieldTypeSchema,
	required: t.Optional(t.Boolean()),
	unique: t.Optional(t.Boolean()),
	defaultValue: t.Optional(t.Nullable(t.String())),
	description: t.Optional(t.Nullable(t.String())),
	settings: t.Optional(Settings)
})
const ColumnModel = t.Object({
	id: Id(),
	name: t.String(),
	dbName: t.String(),
	type: FieldTypeSchema,
	required: t.Boolean(),
	unique: t.Boolean(),
	defaultValue: t.Nullable(t.String()),
	description: t.Nullable(t.String()),
	settings: Settings,
	position: t.Integer()
})
const TableModel = t.Object({
	id: Id(),
	name: t.String(),
	dbName: t.String(),
	schemaVersion: t.Integer(),
	titleColumnId: t.Nullable(Id()),
	module: t.Object({ id: Id(), name: t.String(), schemaName: t.String() }),
	columns: t.Array(ColumnModel),
	path: t.String({ description: 'Its record API: /api/data/<module>/<table>' }),
	imported: t.Optional(
		t.Object(
			{ added: t.Integer(), failed: t.Array(t.Object({ row: t.Integer(), reason: t.String() })) },
			{ description: 'When the table was created with rows: how many were added, and which failed and why' }
		)
	)
})
const Person = t.Nullable(t.Object({ id: Id(), email: t.String() }))
const RecordModel = t.Object({
	id: Id(),
	version: t.Integer(),
	title: t.Nullable(t.String()),
	createdAt: t.String(),
	createdBy: Person,
	modifiedAt: t.String(),
	modifiedBy: Person,
	values: t.Record(t.String(), t.Any()),
	flagged: t.Record(t.String(), t.String()),
	links: t.Record(t.String(), t.String())
})
const Conversion = t.Object({
	converts: t.Integer(),
	flags: t.Array(t.Object({ recordId: Id(), title: t.String(), value: t.String(), reason: t.String() })),
	empties: t.Array(Id())
})
const ErrorBody = t.Object({ error: t.String() }, { additionalProperties: true })
const Write = {
	values: t.Optional(t.Record(t.String(), t.Any(), { description: 'Values by column database name' })),
	flagged: t.Optional(
		t.Record(t.String(), t.Nullable(t.String()), { description: "Values to keep as typed although they don't fit their column" })
	)
}
const ViewSettings = t.Object({
	filters: t.Optional(t.Array(t.Object({ column: t.String(), op: t.String(), value: t.Optional(t.Any()) }))),
	sorts: t.Optional(t.Array(t.Object({ column: t.String(), direction: t.UnionEnum(['asc', 'desc'], { default: undefined }) }))),
	hidden: t.Optional(t.Array(t.String())),
	order: t.Optional(t.Array(t.String())),
	widths: t.Optional(t.Record(t.String(), t.Number({ minimum: 40, maximum: 1200 }))),
	search: t.Optional(t.String())
})
const errors = { 400: ErrorBody, 401: ErrorBody, 404: ErrorBody, 409: ErrorBody, 411: ErrorBody, 413: ErrorBody, 422: ErrorBody, 500: ErrorBody, 503: ErrorBody }

const withPath = (table: TableMeta) => ({ ...table, path: `/api/data/${table.module.schemaName}/${table.dbName}` })

// JSON in a query parameter (filters and sorts), or a 422 that says which.
const jsonParam = (raw: string | undefined, name: string): unknown => {
	if (!raw) return undefined
	let value: unknown
	try {
		value = JSON.parse(raw)
	} catch {
		throw new TableError(422, `${name} must be JSON`)
	}
	if (hasNul(value)) throw new TableError(422, nulMessage)
	return value
}

const zoneParam = (zone: string | undefined) => {
	if (zone === undefined) return undefined
	if (!validTimeZone(zone)) throw new TableError(422, `"${zone}" is not a time zone`)
	return zone
}


// The list query's filter and sort: JSON lists, checked for shape before they reach the query builder.
const filtersParam = (raw: string | undefined): Filter[] | undefined => {
	const value = jsonParam(raw, 'filter')
	if (value === undefined) return undefined
	if (!Array.isArray(value) || !value.every((each) => isObject(each) && typeof each.column === 'string' && typeof each.op === 'string'))
		throw new TableError(422, 'filter must be a JSON list of {"column", "op", "value"}')
	return value as Filter[]
}
const sortsParam = (raw: string | undefined): Sort[] | undefined => {
	const value = jsonParam(raw, 'sort')
	if (value === undefined) return undefined
	if (!Array.isArray(value) || !value.every((each) => isObject(each) && typeof each.column === 'string' && (each.direction === 'asc' || each.direction === 'desc')))
		throw new TableError(422, 'sort must be a JSON list of {"column", "direction": "asc" or "desc"}')
	return value as Sort[]
}

const mustFind = async (db: Db, schemaName: string, dbName: string) => {
	const table = await findTableByPath(db, schemaName, dbName)
	if (!table) throw new TableError(404, 'Table not found')
	return table
}

const describeChange = (table: TableMeta, changes: Record<string, { from?: unknown; to?: unknown }>) =>
	Object.entries(changes).map(([columnId, change]) => {
		const column = table.columns.find(({ id }) => id === Number(columnId))
		const show = (value: unknown) => {
			if (value === undefined || value === null) return ''
			if (typeof value === 'object' && value !== null && 'flagged' in value) return String((value as { flagged: string }).flagged)
			return column ? registry[column.type].format(value as never, column.settings) : String(value)
		}
		return { column: column?.name ?? 'A removed column', from: show(change.from), to: show(change.to) }
	})

// PostgreSQL can't store NUL in text or JSON; refuse it wherever it comes from.
const nulMessage = "Text can't contain the NUL character (\\0)"
const hasNul = (value: unknown): boolean => {
	if (typeof value === 'string') return value.includes('\0')
	if (Array.isArray(value)) return value.some(hasNul)
	if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype)
		return Object.entries(value).some(([key, each]) => key.includes('\0') || hasNul(each))
	return false
}

export const tableRoutes = (db: Db) =>
	new Elysia({ detail: { tags: ['Tables'] } })
		.use(authGuard(db))
		// Before the schema is checked: a JSON body is an object, and so are its
		// values and flagged values (keyed by column), so nothing lands as an empty write.
		.onTransform(({ request, body }) => {
			if (body === undefined || !(request.headers.get('content-type') ?? '').startsWith('application/json')) return
			if (!isObject(body) || (body.values !== undefined && !isObject(body.values)) || (body.flagged !== undefined && !isObject(body.flagged)))
				throw new TableError(422, notAnObject)
		})
		.onBeforeHandle(({ request, params, query, body }) => {
			// The raw path too: on a listening server the hook can see route params
			// still encoded ("%00") that are decoded later for the handler.
			const path = new URL(request.url).pathname
			if (/%00/i.test(path) || hasNul(params) || hasNul(query) || hasNul(body)) throw new TableError(422, nulMessage)
		})
		.model({ DataTable: TableModel, DataRecord: RecordModel })
		// ── Tables and columns ───────────────────────────────────────────────
		.get('/tables', async () => (await listTables(db)).map(withPath), {
			auth: true,
			response: { 200: t.Array(t.Ref('DataTable')), ...errors },
			detail: { summary: 'List tables', description: 'Every table people have made, by module.' }
		})
		.get('/tables/modules', () => db.select().from(tableModules).orderBy(sql`lower(${tableModules.name})`), {
			auth: true,
			response: { 200: t.Array(t.Object({ id: Id(), name: t.String(), schemaName: t.String(), createdAt: t.Date() })), ...errors },
			detail: { summary: 'List modules', description: 'Each module is its own database schema.' }
		})
		.post(
			'/tables',
			async ({ body, user, status }) => {
				const { import: file, ...spec } = body
				if (file) checkRowCount(file.rows.length)
				// The table and its rows are one transaction: both are made, or neither.
				const made = await db.transaction(async (tx) => {
					const table = await createTable(tx, spec, user.id)
					if (!file) return { table }
					const mapping = table.columns
						.map((column, index) => ({ source: file.sources[index], column }))
						.filter((each): each is { source: number; column: (typeof table.columns)[number] } => typeof each.source === 'number' && isImportable(each.column))
						.map(({ source, column }) => ({ source, column: column.dbName }))
					const result = await importRows(tx, table, { rows: file.rows, rowNumbers: file.rowNumbers, mapping, mode: 'add', timeZone: zoneParam(file.timeZone), dryRun: false }, user.id)
					return { table, imported: { added: result.added, failed: result.failed } }
				})
				return status(201, { ...withPath(made.table), ...(made.imported ? { imported: made.imported } : {}) })
			},
			{
				auth: true,
				parse: exactJson,
				body: t.Object({
					name: t.String(),
					module: t.String({ description: 'An existing module, or a new one' }),
					columns: t.Array(ColumnSpec, { maxItems: 200 }),
					titleColumn: t.Optional(t.Integer({ minimum: 0, description: 'Which column (by position) names a record' })),
					import: t.Optional(
						t.Object(
							{
								rows: t.Array(t.Array(t.Nullable(t.Union([t.String(), t.Number(), t.Boolean()]))), { description: 'At most 50,000' }),
								rowNumbers: t.Array(t.Integer({ minimum: 1 }), { description: 'Each row’s number in the spreadsheet' }),
								sources: t.Array(t.Nullable(t.Integer({ minimum: 0 })), { description: 'For each column (by position), which file column fills it, or null' }),
								timeZone: t.Optional(t.String({ description: 'Where the file was made (IANA name); UTC if absent' }))
							},
							{ description: 'Rows to import into the new table in the same step: if they can’t be imported at all, the table isn’t made either' }
						)
					)
				}),
				response: { 201: 'DataTable', ...errors },
				detail: { summary: 'Create a table', description: 'Makes a real table in the module’s schema (the module is created if new), with rows from a file if given.' }
			}
		)
		.get('/tables/:id', async ({ params }) => withPath(await mustLoad(db, params.id)), {
			auth: true,
			params: idParams('Table'),
			response: { 200: 'DataTable', ...errors },
			detail: { summary: 'A table and its columns' }
		})
		.post(
			'/tables/:id/columns',
			async ({ params, body, status }) => {
				await db.transaction((tx) => addColumn(tx, params.id, body))
				return status(201, withPath((await loadTable(db, params.id))!))
			},
			{
				auth: true,
				parse: exactJson,
				params: idParams('Table'),
				body: ColumnSpec,
				response: { 201: 'DataTable', ...errors },
				detail: { summary: 'Add a column', description: 'A required column needs a default when the table has records.' }
			}
		)
		.patch(
			'/tables/:id/columns/:columnId',
			async ({ params, body }) => {
				const { name, position, dryRun, ...change } = body
				// A rehearsal runs the same operations, then rolls them back.
				let result: Awaited<ReturnType<typeof changeColumn>> | null = null
				try {
					await db.transaction(async (tx) => {
						if (name !== undefined) await renameColumn(tx, params.id, params.columnId, name)
						if (position !== undefined) await moveColumn(tx, params.id, params.columnId, position)
						if (Object.keys(change).length) result = await changeColumn(tx, params.id, params.columnId, change, Boolean(dryRun))
						if (dryRun) tx.rollback()
					})
				} catch (error) {
					if (!(dryRun && error instanceof TransactionRollbackError)) throw error
				}
				const conversion = (result as Awaited<ReturnType<typeof changeColumn>> | null)?.conversion ?? null
				return { table: withPath((await loadTable(db, params.id))!), conversion }
			},
			{
				auth: true,
				parse: exactJson,
				params: t.Object({ id: Id(), columnId: Id() }),
				body: t.Object({
					name: t.Optional(t.String()),
					position: t.Optional(t.Integer({ minimum: 0 })),
					type: t.Optional(FieldTypeSchema),
					required: t.Optional(t.Boolean()),
					unique: t.Optional(t.Boolean()),
					defaultValue: t.Optional(t.Nullable(t.String())),
					description: t.Optional(t.Nullable(t.String())),
					settings: t.Optional(Settings),
					dryRun: t.Optional(t.Boolean({ description: 'Rehearse: say what would convert or be flagged, change nothing' }))
				}),
				response: { 200: t.Object({ table: t.Ref('DataTable'), conversion: t.Nullable(Conversion) }), ...errors },
				detail: {
					summary: 'Change a column',
					description:
						'Rename, move, retype (values that won’t convert are kept, flagged) or change its settings. Send dryRun first to see the consequence.'
				}
			}
		)
		.delete(
			'/tables/:id/columns/:columnId',
			async ({ params, query }) => {
				const dryRun = query.dryRun === 'true'
				const loses = await db.transaction((tx) => removeColumn(tx, params.id, params.columnId, query.confirm, dryRun))
				return { ...loses, removed: !dryRun }
			},
			{
				auth: true,
				params: t.Object({ id: Id(), columnId: Id() }),
				query: t.Object({
					confirm: t.Optional(t.String({ description: 'The column’s name, typed back' })),
					dryRun: t.Optional(t.UnionEnum(['true', 'false'], { default: undefined }))
				}),
				response: { 200: t.Object({ column: t.String(), values: t.Integer(), removed: t.Boolean() }), ...errors },
				detail: { summary: 'Remove a column', description: 'Says how many values will be lost (dryRun), then needs the name typed back.' }
			}
		)
		.put(
			'/tables/:id/title-column',
			async ({ params, body }) => {
				await db.transaction((tx) => setTitleColumn(tx, params.id, body.columnId))
				return withPath((await loadTable(db, params.id))!)
			},
			{
				auth: true,
				parse: exactJson,
				params: idParams('Table'),
				body: t.Object({ columnId: Id() }),
				response: { 200: 'DataTable', ...errors },
				detail: { summary: 'Choose the column that names a record' }
			}
		)
		// ── Import ───────────────────────────────────────────────────────────
		.post(
			'/tables/:id/import',
			async ({ params, body, user }) => {
				const table = await mustLoad(db, params.id)
				return importRows(db, table, { ...body, timeZone: zoneParam(body.timeZone) }, user.id)
			},
			{
				auth: true,
				parse: exactJson,
				params: idParams('Table'),
				body: t.Object({
					rows: t.Array(t.Array(t.Nullable(t.Union([t.String(), t.Number(), t.Boolean()]))), { description: 'At most 50,000' }),
					rowNumbers: t.Array(t.Integer({ minimum: 1 }), { description: 'Each row’s number in the spreadsheet' }),
					mapping: t.Array(t.Object({ source: t.Integer({ minimum: 0 }), column: t.String() })),
					mode: t.UnionEnum(['add', 'update'], { default: undefined }),
					matchOn: t.Optional(t.String()),
					timeZone: t.Optional(t.String({ description: 'Where the file was made (IANA name): date-times without a zone are read there; UTC if absent' })),
					dryRun: t.Boolean()
				}),
				response: {
					200: t.Object({
						added: t.Integer(),
						updated: t.Integer(),
						unchanged: t.Integer(),
						failed: t.Array(t.Object({ row: t.Integer(), reason: t.String() })),
						unmatched: t.Array(t.Object({ row: t.Integer(), value: t.String() })),
						dryRun: t.Boolean()
					}),
					...errors
				},
				detail: {
					summary: 'Import rows',
					description: 'Adds rows, or updates rows that match on a column (blank cells leave values alone). Rows that fail are reported by spreadsheet row number; the others are imported.'
				}
			}
		)
		// ── A person's arrangement of a table ────────────────────────────────
		.get(
			'/tables/:id/view',
			async ({ params, user }) => {
				const [row] = await db.select().from(viewSettings).where(and(eq(viewSettings.userId, user.id), eq(viewSettings.tableId, params.id)))
				return (row?.settings ?? {}) as typeof ViewSettings.static
			},
			{ auth: true, params: idParams('Table'), response: { 200: ViewSettings, ...errors }, detail: { summary: 'My arrangement of a table' } }
		)
		.put(
			'/tables/:id/view',
			async ({ params, body, user }) => {
				await mustLoad(db, params.id)
				await db
					.insert(viewSettings)
					.values({ userId: user.id, tableId: params.id, settings: body })
					.onConflictDoUpdate({ target: [viewSettings.userId, viewSettings.tableId], set: { settings: body, updatedAt: new Date() } })
				return body
			},
			{
				auth: true,
				parse: exactJson,
				params: idParams('Table'),
				body: ViewSettings,
				response: { 200: ViewSettings, ...errors },
				detail: { summary: 'Remember my arrangement', description: 'Filters, sorts, hidden and ordered columns, widths: yours only.' }
			}
		)
		// ── Comments, history and files ──────────────────────────────────────
		.get(
			'/tables/:id/records/:recordId/activity',
			async ({ params }) => {
				const table = await mustLoad(db, params.id)
				const comments = await db
					.select({ id: recordComments.id, body: recordComments.body, at: recordComments.createdAt, email: users.email })
					.from(recordComments)
					.leftJoin(users, eq(users.id, recordComments.authorId))
					.where(and(eq(recordComments.tableId, params.id), eq(recordComments.recordId, params.recordId)))
				const history = await db
					.select({ id: recordHistory.id, action: recordHistory.action, changes: recordHistory.changes, at: recordHistory.at, email: users.email })
					.from(recordHistory)
					.leftJoin(users, eq(users.id, recordHistory.userId))
					.where(and(eq(recordHistory.tableId, params.id), eq(recordHistory.recordId, params.recordId)))
					.orderBy(desc(recordHistory.at))
				const items = [
					...comments.map((comment) => ({ kind: 'comment' as const, id: comment.id, at: comment.at.toISOString(), by: comment.email, body: comment.body, changes: [] })),
					...history.map((entry) => ({
						kind: entry.action as 'created' | 'changed' | 'deleted' | 'imported',
						id: entry.id,
						at: entry.at.toISOString(),
						by: entry.email,
						body: null,
						changes: describeChange(table, entry.changes as Record<string, { from?: unknown; to?: unknown }>)
					}))
				]
				return items.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
			},
			{
				auth: true,
				params: t.Object({ id: Id(), recordId: Id() }),
				response: {
					200: t.Array(
						t.Object({
							kind: t.UnionEnum(['comment', 'created', 'changed', 'deleted', 'imported'], { default: undefined }),
							id: Id(),
							at: t.String(),
							by: t.Nullable(t.String()),
							body: t.Nullable(t.String()),
							changes: t.Array(t.Object({ column: t.String(), from: t.String(), to: t.String() }))
						})
					),
					...errors
				},
				detail: { summary: 'A record’s comments and history', description: 'Newest first.' }
			}
		)
		.post(
			'/tables/:id/records/:recordId/comments',
			async ({ params, body, user, status }) => {
				const table = await mustLoad(db, params.id)
				if (!(await getRecord(db, table, params.recordId))) throw new TableError(404, 'Record not found')
				const text = body.body.trim()
				if (!text) throw new TableError(422, "A comment can't be blank")
				const [comment] = await db.insert(recordComments).values({ tableId: params.id, recordId: params.recordId, authorId: user.id, body: text }).returning()
				return status(201, { id: comment.id, at: comment.createdAt.toISOString(), by: user.email, body: comment.body })
			},
			{
				auth: true,
				parse: exactJson,
				params: t.Object({ id: Id(), recordId: Id() }),
				body: t.Object({ body: t.String({ maxLength: 10000 }) }),
				response: { 201: t.Object({ id: Id(), at: t.String(), by: t.String(), body: t.String() }), ...errors },
				detail: { summary: 'Comment on a record' }
			}
		)
		.get(
			'/tables/:id/records/:recordId/files',
			({ params }) =>
				db
					.select({ id: recordFiles.id, columnId: recordFiles.columnId, fileName: recordFiles.fileName, contentType: recordFiles.contentType, size: recordFiles.size })
					.from(recordFiles)
					.where(and(eq(recordFiles.tableId, params.id), eq(recordFiles.recordId, params.recordId))),
			{
				auth: true,
				params: t.Object({ id: Id(), recordId: Id() }),
				response: { 200: t.Array(t.Object({ id: Id(), columnId: Id(), fileName: t.String(), contentType: t.String(), size: t.Integer() })), ...errors },
				detail: { summary: 'A record’s files' }
			}
		)
		.post(
			'/tables/:id/records/:recordId/files',
			async ({ params, body, user, status }) => {
				const table = await mustLoad(db, params.id)
				const column = table.columns.find(({ id }) => id === body.columnId)
				if (!column || column.type !== 'attachment') throw new TableError(422, 'That column doesn’t take files')
				if (!(await getRecord(db, table, params.recordId))) throw new TableError(404, 'Record not found')
				const content = Buffer.from(await body.file.arrayBuffer())
				const [file] = await db
					.insert(recordFiles)
					.values({
						tableId: params.id,
						columnId: column.id,
						recordId: params.recordId,
						fileName: body.file.name || 'file',
						contentType: body.file.type || 'application/octet-stream',
						size: content.length,
						content,
						createdById: user.id
					})
					.returning({ id: recordFiles.id, columnId: recordFiles.columnId, fileName: recordFiles.fileName, contentType: recordFiles.contentType, size: recordFiles.size })
				return status(201, file)
			},
			{
				auth: true,
				parse: 'multipart/form-data',
				params: t.Object({ id: Id(), recordId: Id() }),
				body: t.Object({ columnId: t.Numeric(), file: t.File({ maxSize: '10m' }) }),
				response: { 201: t.Object({ id: Id(), columnId: Id(), fileName: t.String(), contentType: t.String(), size: t.Integer() }), ...errors },
				detail: { summary: 'Attach a file', description: 'Up to 10 MB.' }
			}
		)
		.get(
			'/tables/files/:id',
			async ({ params, status }) => {
				const [file] = await db.select().from(recordFiles).where(eq(recordFiles.id, params.id))
				if (!file) return status(404, { error: 'File not found' })
				return new Response(new Uint8Array(file.content), {
					headers: {
						'content-type': file.contentType,
						'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
					}
				})
			},
			{ auth: true, params: idParams('File'), detail: { summary: 'Download a file' } }
		)
		.delete(
			'/tables/files/:id',
			async ({ params, status }) => {
				const deleted = await db.delete(recordFiles).where(eq(recordFiles.id, params.id)).returning({ id: recordFiles.id })
				return deleted.length ? status(204, undefined) : status(404, { error: 'File not found' })
			},
			{ auth: true, params: idParams('File'), response: { 204: t.Void(), ...errors }, detail: { summary: 'Remove a file' } }
		)
		// ── Every table's records (documented per table; see openapi.ts) ─────
		.get(
			'/data/:schema/:table',
			async ({ params, query }) => {
				const table = await mustFind(db, params.schema, params.table)
				return listRecords(db, table, {
					filters: filtersParam(query.filter),
					sorts: sortsParam(query.sort),
					search: query.q,
					timeZone: zoneParam(query.timeZone),
					limit: query.limit,
					offset: query.offset
				})
			},
			{
				auth: true,
				params: t.Object({ schema: t.String(), table: t.String() }),
				query: t.Object({
					filter: t.Optional(t.String()),
					sort: t.Optional(t.String()),
					q: t.Optional(t.String()),
					timeZone: t.Optional(t.String({ description: "The viewer's time zone (IANA name), for date-time filters; UTC if absent" })),
					limit: t.Optional(t.Integer({ minimum: 1, maximum: 5000 })),
					offset: t.Optional(t.Integer({ minimum: 0 }))
				}),
				response: { 200: t.Object({ records: t.Array(t.Ref('DataRecord')), total: t.Integer() }), ...errors },
				detail: { hide: true }
			}
		)
		.post(
			'/data/:schema/:table',
			async ({ params, body, user, status }) => {
				const table = await mustFind(db, params.schema, params.table)
				const { record, created } = await createRecord(db, table, body, user.id)
				return status(created ? 201 : 200, record)
			},
			{
				auth: true,
				parse: exactJson,
				params: t.Object({ schema: t.String(), table: t.String() }),
				body: t.Object({ ...Write, requestId: t.Optional(t.String({ format: 'uuid' })) }),
				response: { 200: 'DataRecord', 201: 'DataRecord', ...errors },
				detail: { hide: true }
			}
		)
		.get(
			'/data/:schema/:table/:id',
			async ({ params }) => {
				const table = await mustFind(db, params.schema, params.table)
				const record = await getRecord(db, table, params.id)
				if (!record) throw new TableError(404, 'Record not found')
				return record
			},
			{
				auth: true,
				params: t.Object({ schema: t.String(), table: t.String(), id: Id({ error: 'Record id must be a whole number' }) }),
				response: { 200: 'DataRecord', ...errors },
				detail: { hide: true }
			}
		)
		.patch(
			'/data/:schema/:table/:id',
			async ({ params, body, user }) => updateRecord(db, await mustFind(db, params.schema, params.table), params.id, body, user.id),
			{
				auth: true,
				parse: exactJson,
				params: t.Object({ schema: t.String(), table: t.String(), id: Id({ error: 'Record id must be a whole number' }) }),
				body: t.Object({ ...Write, version: t.Optional(t.Integer({ minimum: 1, description: 'The version you loaded' })) }),
				response: { 200: 'DataRecord', ...errors },
				detail: { hide: true }
			}
		)
		.delete(
			'/data/:schema/:table/:id',
			async ({ params, user, status }) => {
				await deleteRecord(db, await mustFind(db, params.schema, params.table), params.id, user.id)
				return status(204, undefined)
			},
			{
				auth: true,
				params: t.Object({ schema: t.String(), table: t.String(), id: Id({ error: 'Record id must be a whole number' }) }),
				response: { 204: t.Void(), ...errors },
				detail: { hide: true }
			}
		)

