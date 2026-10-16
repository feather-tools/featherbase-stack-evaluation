import { type SQL, sql, TransactionRollbackError } from 'drizzle-orm'
import { MAX_IMPORT_ROWS, registry, type Value } from '../../shared/field-types'
import type { Db } from '../db'
import { postgresFailure } from '../errors'
import { TableError, type Tx, valueFromJson } from './ddl'
import { type Column, loadTable, type TableMeta, tableIdentifier, titleColumn } from './meta'

// Importing spreadsheet rows into a table (change 07): add them, or update the
// records that match on a column. Rows that break a rule are reported by their
// spreadsheet row number and the rest are imported. A dry run does the same
// work and rolls it back, so its counts are exactly what an import would do.

export type ImportRequest = {
	rows: (string | number | boolean | null)[][]
	rowNumbers: number[]
	mapping: { source: number; column: string }[]
	mode: 'add' | 'update'
	matchOn?: string
	dryRun: boolean
	timeZone?: string
}

export type ImportResult = {
	added: number
	updated: number
	unchanged: number
	failed: { row: number; reason: string }[]
	unmatched: { row: number; value: string }[]
	dryRun: boolean
}

const id = (name: string) => sql.identifier(name)
const rows = async <T = Record<string, unknown>>(tx: Tx, query: SQL) => (await tx.execute(query)) as unknown as T[]
const blank = (raw: unknown) => raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')
const physical = (column: Column) => registry[column.type].sqlType(column.settings) !== null
const keyOf = (value: Value) => JSON.stringify(value)
const shown = (raw: unknown) => {
	const text = String(raw)
	return text.length > 40 ? `${text.slice(0, 40)}…` : text
}

export const checkRowCount = (count: number) => {
	if (count > MAX_IMPORT_ROWS)
		throw new TableError(422, `At most ${MAX_IMPORT_ROWS.toLocaleString('en-US')} rows can be imported at once; this file has ${count.toLocaleString('en-US')}`)
}
export const isImportable = (column: Column) => physical(column)

// `db` may be a transaction already open (a new table and its rows are one step).
export const importRows = async (db: Pick<Db, 'transaction'>, table: TableMeta, input: ImportRequest, userId: number): Promise<ImportResult> => {
	checkRowCount(input.rows.length)
	if (input.rows.length !== input.rowNumbers.length) throw new TableError(422, 'Every row needs its spreadsheet row number')
	const mapping = input.mapping.map(({ source, column: dbName }) => {
		const column = table.columns.find((each) => each.dbName === dbName)
		if (!column) throw new TableError(422, `Unknown column "${dbName}"`)
		if (!physical(column)) throw new TableError(422, `"${column.name}" can't be imported: add files in the form`)
		return { source, column }
	})
	if (new Set(mapping.map(({ column }) => column.id)).size !== mapping.length) throw new TableError(422, 'Two file columns go into the same column')
	const match = input.mode === 'update' ? mapping.find(({ column }) => column.dbName === input.matchOn) : undefined
	if (input.mode === 'update' && !match) throw new TableError(422, 'Choose a mapped column to match rows on')

	const result: ImportResult = { added: 0, updated: 0, unchanged: 0, failed: [], unmatched: [], dryRun: input.dryRun }
	try {
		await db.transaction(async (tx) => {
			await run(tx, table, input, mapping, match, userId, result)
			if (input.dryRun) tx.rollback()
		})
	} catch (error) {
		if (!(input.dryRun && error instanceof TransactionRollbackError)) throw error
	}
	return result
}

const run = async (
	tx: Tx,
	table: TableMeta,
	input: ImportRequest,
	mapping: { source: number; column: Column }[],
	match: { source: number; column: Column } | undefined,
	userId: number,
	result: ImportResult
) => {
	// Linked records by title, looked up once per distinct value.
	const linkCache = new Map<string, { ok: true; value: Value } | { ok: false; reason: string }>()
	const parseCell = async (column: Column, raw: unknown) => {
		const parsed = registry[column.type].parse(raw, column.settings, { timeZone: input.timeZone ?? 'UTC' })
		if (column.type !== 'link') return parsed
		const key = `${column.id}:${String(raw).trim().toLowerCase()}`
		const cached = linkCache.get(key)
		if (cached) return cached
		const target = await loadTable(tx, column.settings.linkTableId!)
		const title = target && titleColumn(target)
		let found: { ok: true; value: Value } | { ok: false; reason: string } = { ok: false, reason: `is not a record in ${target?.name ?? 'the linked table'}` }
		if (target) {
			const byId = parsed.ok ? await rows(tx, sql`select id from ${tableIdentifier(target)} where id = ${parsed.value}`) : []
			if (byId.length) found = { ok: true, value: parsed.ok ? parsed.value : null }
			else if (title && physical(title)) {
				const matches = await rows<{ id: number }>(
					tx,
					sql`select id from ${tableIdentifier(target)} where lower(${id(title.dbName)}::text) = lower(${String(raw).trim()}) limit 2`
				)
				if (matches.length === 1) found = { ok: true, value: Number(matches[0].id) }
				else if (matches.length > 1) found = { ok: false, reason: `matches more than one record in ${target.name}` }
			}
		}
		linkCache.set(key, found)
		return found
	}

	// Values already in the table, for unique columns (and the column to match on).
	const existing = new Map<number, Map<string, number[]>>()
	const existingValues = async (column: Column) => {
		let values = existing.get(column.id)
		if (!values) {
			values = new Map()
			const found = await rows<{ id: number; v: unknown }>(
				tx,
				sql`select id, to_jsonb(${id(column.dbName)}) as v from ${tableIdentifier(table)} where ${id(column.dbName)} is not null`
			)
			for (const row of found) {
				const key = keyOf(row.v as Value)
				values.set(key, [...(values.get(key) ?? []), Number(row.id)])
			}
			existing.set(column.id, values)
		}
		return values
	}
	const inFile = new Map<number, Map<string, number>>()

	const pending: { row: number; values: Map<Column, Value> }[] = []
	rows: for (const [index, cells] of input.rows.entries()) {
		const row = input.rowNumbers[index]
		const values = new Map<Column, Value>()
		for (const { source, column } of mapping) {
			const raw = cells[source]
			if (blank(raw)) continue
			const parsed = await parseCell(column, raw)
			if (!parsed.ok) {
				result.failed.push({ row, reason: `${column.name}: "${shown(raw)}" ${parsed.reason}` })
				continue rows
			}
			values.set(column, parsed.value)
		}

		if (input.mode === 'update') {
			const key = values.get(match!.column)
			if (key === undefined || key === null) {
				result.failed.push({ row, reason: `${match!.column.name} is empty, so it matches nothing` })
				continue
			}
			const ids = (await existingValues(match!.column)).get(keyOf(key)) ?? []
			if (!ids.length) {
				result.unmatched.push({ row, value: shown(cells[match!.source]) })
				continue
			}
			if (ids.length > 1) {
				result.failed.push({ row, reason: `${match!.column.name} "${shown(cells[match!.source])}" matches ${ids.length} records` })
				continue
			}
			values.delete(match!.column)
			const outcome = await updateOne(tx, table, ids[0], values, userId)
			if (outcome === 'unchanged') result.unchanged++
			else if (outcome === 'updated') result.updated++
			else result.failed.push({ row, reason: outcome })
			continue
		}

		// Adding: defaults, required and unique.
		for (const column of table.columns) {
			if (values.has(column) || !physical(column) || column.defaultValue === null) continue
			const parsed = registry[column.type].parse(column.defaultValue, column.settings)
			if (parsed.ok) values.set(column, parsed.value)
		}
		const missing = table.columns.find((column) => column.required && physical(column) && (values.get(column) ?? null) === null)
		if (missing) {
			result.failed.push({ row, reason: `${missing.name} is required` })
			continue
		}
		for (const column of table.columns.filter((each) => each.unique && values.get(each) !== undefined && values.get(each) !== null)) {
			const key = keyOf(values.get(column)!)
			const shownValue = registry[column.type].format(values.get(column)!, column.settings)
			if ((await existingValues(column)).has(key)) {
				result.failed.push({ row, reason: `${column.name} "${shownValue}" is already used` })
				continue rows
			}
			const seen = inFile.get(column.id) ?? new Map<string, number>()
			inFile.set(column.id, seen)
			if (seen.has(key)) {
				result.failed.push({ row, reason: `${column.name} "${shownValue}" is also in row ${seen.get(key)}` })
				continue rows
			}
			seen.set(key, row)
		}
		pending.push({ row, values })
	}

	// Good new rows, in batches: one statement per 500.
	const columns = table.columns.filter(physical)
	for (let start = 0; start < pending.length; start += 500) {
		const batch = pending.slice(start, start + 500).map(({ values }) => Object.fromEntries(columns.map((column) => [column.dbName, values.get(column) ?? null])))
		const inserted = await rows<{ id: number }>(
			tx,
			sql`insert into ${tableIdentifier(table)} (created_by, modified_by, ${sql.join(columns.map((column) => sql`${id(column.dbName)}`), sql`, `)})
				select ${userId}, ${userId}, ${sql.join(
					columns.map((column) => valueFromJson(column.type, sql`x.data -> ${column.dbName}`)),
					sql`, `
				)}
				from jsonb_array_elements(${JSON.stringify(batch)}::text::jsonb) with ordinality as x(data, n) order by x.n
				returning id`
		)
		await tx.execute(
			sql`insert into record_history (table_id, record_id, user_id, action, changes)
				select ${table.id}, id, ${userId}, 'imported', '{}'::jsonb from unnest(${`{${inserted.map(({ id: recordId }) => recordId).join(',')}}`}::bigint[]) as id`
		)
		result.added += inserted.length
	}
	result.failed.sort((a, b) => a.row - b.row)
}

// One matched record: only the cells given (blank cells were left out), inside a
// savepoint so a refused row doesn't undo the others.
const updateOne = async (tx: Tx, table: TableMeta, recordId: number, values: Map<Column, Value>, userId: number) => {
	const [current] = await rows<{ row: Record<string, unknown> }>(tx, sql`select to_jsonb(t) as row from ${tableIdentifier(table)} t where id = ${recordId} for update`)
	const flagged = (current.row.flagged_values ?? {}) as Record<string, string>
	const changes: Record<string, unknown> = {}
	const sets: SQL[] = []
	let flags = sql`flagged_values`
	for (const [column, value] of values) {
		const before = (current.row[column.dbName] ?? null) as Value
		const same = keyOf(column.type === 'dateTime' && before ? new Date(String(before)).toISOString() : before) === keyOf(value)
		if (same && flagged[column.id] === undefined) continue
		changes[column.id] = { from: flagged[column.id] !== undefined ? { flagged: flagged[column.id] } : before, to: value }
		sets.push(sql`${id(column.dbName)} = ${valueFromJson(column.type, sql`${JSON.stringify(value)}::text::jsonb`)}`)
		flags = sql`(${flags}) - ${String(column.id)}`
	}
	if (!sets.length) return 'unchanged' as const
	try {
		await tx.transaction(async (savepoint) => {
			await savepoint.execute(
				sql`update ${tableIdentifier(table)} set ${sql.join(sets, sql`, `)}, flagged_values = ${flags}, version = version + 1, modified_at = now(), modified_by = ${userId} where id = ${recordId}`
			)
			await savepoint.execute(
				sql`insert into record_history (table_id, record_id, user_id, action, changes) values (${table.id}, ${recordId}, ${userId}, 'imported', ${JSON.stringify(changes)}::text::jsonb)`
			)
		})
		return 'updated' as const
	} catch (error) {
		const failure = postgresFailure(error) as { errno?: string; constraint?: string } | undefined
		if (failure?.errno === '23505') {
			const columnId = Number(/_c(\d+)_/.exec(failure.constraint ?? '')?.[1])
			return `${table.columns.find(({ id: each }) => each === columnId)?.name ?? 'A value'} is already used by another record`
		}
		throw error
	}
}
