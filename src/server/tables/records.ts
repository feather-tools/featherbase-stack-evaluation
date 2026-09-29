import { sql, type SQL } from 'drizzle-orm'
import { type Operator, registry, unaryOperators, type Value } from '../../shared/field-types'
import type { Db } from '../db'
import { postgresFailure } from '../errors'
import { TableError, type Tx, valueFromJson } from './ddl'
import { type Column, loadTable, type TableMeta, tableIdentifier, titleColumn } from './meta'

// Records of the tables people create: reading, filtering, and writing with
// versions, flagged values and history (change 07).

export type Person = { id: number; email: string }
export type ApiRecord = {
	id: number
	version: number
	title: string | null
	createdAt: string
	createdBy: Person | null
	modifiedAt: string
	modifiedBy: Person | null
	values: Record<string, Value>
	// Values kept as typed because they don't fit their column, by column.
	flagged: Record<string, string>
	// Titles of linked records, by column: { supplier: "Acme Traders" }.
	links: Record<string, string>
}

export type Filter = { column: string; op: Operator; value?: unknown }
export type Sort = { column: string; direction: 'asc' | 'desc' }
// `timeZone`: the viewer's, for date-time filters ("is" a day, and times written without a zone).
export type ListQuery = { filters?: Filter[]; sorts?: Sort[]; search?: string; limit?: number; offset?: number; timeZone?: string }

const id = (name: string) => sql.identifier(name)
const rows = async <T = Record<string, unknown>>(db: Pick<Db, 'execute'>, query: SQL) => (await db.execute(query)) as unknown as T[]
const physical = (column: Column) => registry[column.type].sqlType(column.settings) !== null
const col = (column: Column) => sql`t.${id(column.dbName)}`
const iso = (value: unknown) => (value === null || value === undefined ? null : new Date(String(value)).toISOString())

const person = (idValue: unknown, email: unknown): Person | null => (idValue === null || idValue === undefined ? null : { id: Number(idValue), email: String(email) })

// The select list: the record, its people, link titles and attachment counts.
const selectRecords = (table: TableMeta, links: TableMeta[]) => {
	const linkTitles = table.columns
		.filter((column) => column.type === 'link')
		.map((column) => {
			const target = links.find(({ id: tableId }) => tableId === column.settings.linkTableId)
			const title = target && titleColumn(target)
			const expr = target && title && physical(title) ? sql`(select l.${id(title.dbName)}::text from ${tableIdentifier(target)} l where l.id = ${col(column)})` : sql`null`
			return sql`, ${expr} as ${id(`link_${column.id}`)}`
		})
	const files = table.columns
		.filter((column) => column.type === 'attachment')
		.map(
			(column) =>
				sql`, (select count(*)::int from record_files f where f.table_id = ${table.id} and f.column_id = ${column.id} and f.record_id = t.id) as ${id(`files_${column.id}`)}`
		)
	return sql`select to_jsonb(t) as row, cu.email as created_by_email, mu.email as modified_by_email ${sql.join(linkTitles, sql``)} ${sql.join(files, sql``)}
		from ${tableIdentifier(table)} t
		left join public.users cu on cu.id = t.created_by
		left join public.users mu on mu.id = t.modified_by`
}

const toRecord = (table: TableMeta, raw: Record<string, unknown>): ApiRecord => {
	const row = raw.row as Record<string, unknown>
	const flaggedById = (row.flagged_values ?? {}) as Record<string, string>
	const values: Record<string, Value> = {}
	const flagged: Record<string, string> = {}
	const links: Record<string, string> = {}
	for (const column of table.columns) {
		if (column.type === 'attachment') values[column.dbName] = Number(raw[`files_${column.id}`] ?? 0)
		else {
			let value = (row[column.dbName] ?? null) as Value
			if (column.type === 'dateTime') value = iso(value)
			if (column.type === 'multipleChoice' && Array.isArray(value) && !value.length) value = null
			values[column.dbName] = value
		}
		if (flaggedById[column.id] !== undefined) flagged[column.dbName] = flaggedById[column.id]
		if (column.type === 'link' && raw[`link_${column.id}`] !== null && raw[`link_${column.id}`] !== undefined)
			links[column.dbName] = String(raw[`link_${column.id}`])
	}
	const title = titleColumn(table)
	return {
		id: Number(row.id),
		version: Number(row.version),
		title: title ? (flagged[title.dbName] ?? (values[title.dbName] === null ? null : registry[title.type].format(values[title.dbName], title.settings))) : null,
		createdAt: iso(row.created_at)!,
		createdBy: person(row.created_by, raw.created_by_email),
		modifiedAt: iso(row.modified_at)!,
		modifiedBy: person(row.modified_by, raw.modified_by_email),
		values,
		flagged,
		links
	}
}

const linkedTables = async (db: Pick<Db, 'select'>, table: TableMeta) => {
	const ids = [...new Set(table.columns.filter(({ type }) => type === 'link').map(({ settings }) => settings.linkTableId!))]
	return (await Promise.all(ids.map((tableId) => loadTable(db, tableId)))).filter((found): found is TableMeta => found !== undefined)
}

// ── Filters, sorts, search ──────────────────────────────────────────────────

const columnNamed = (table: TableMeta, dbName: string) => {
	const column = table.columns.find((each) => each.dbName === dbName)
	if (!column) throw new TableError(422, `Unknown column "${dbName}"`)
	return column
}

const textLike = new Set(['text', 'longText', 'email', 'phone', 'url', 'singleChoice'])

const filterSql = (table: TableMeta, filter: Filter, zone = 'UTC'): SQL => {
	const column = columnNamed(table, filter.column)
	const info = registry[column.type]
	if (!info.operators.includes(filter.op)) throw new TableError(422, `"${column.name}" can't be filtered with "${filter.op}"`)
	const c = col(column)
	if (filter.op === 'hasFiles' || filter.op === 'hasNoFiles') {
		const exists = sql`exists (select 1 from record_files f where f.table_id = ${table.id} and f.column_id = ${column.id} and f.record_id = t.id)`
		return filter.op === 'hasFiles' ? exists : sql`not ${exists}`
	}
	if (filter.op === 'isEmpty') return column.type === 'multipleChoice' ? sql`(${c} is null or cardinality(${c}) = 0)` : sql`${c} is null`
	if (filter.op === 'isNotEmpty') return column.type === 'multipleChoice' ? sql`cardinality(${c}) > 0` : sql`${c} is not null`
	if (filter.op === 'isYes') return sql`${c} is true`
	if (filter.op === 'isNo') return sql`${c} is not true`
	if (unaryOperators.includes(filter.op)) throw new TableError(422, `Unknown filter "${filter.op}"`)
	const valueOf = (raw: unknown) => {
		if (textLike.has(column.type) && column.type !== 'singleChoice') {
			if (typeof raw !== 'string' || !raw.trim()) throw new TableError(422, `The filter on "${column.name}" needs a value`)
			return raw.trim()
		}
		const parsed = info.parse(raw, column.settings, { timeZone: zone })
		if (!parsed.ok || parsed.value === null) throw new TableError(422, `The filter value for "${column.name}" ${parsed.ok ? 'is missing' : parsed.reason}`)
		return parsed.value
	}
	if (filter.op === 'isAnyOf' || filter.op === 'hasAnyOf' || filter.op === 'hasAllOf') {
		const list = (Array.isArray(filter.value) ? filter.value : [filter.value]).map((each) => valueOf(each))
		const values = list.flatMap((each) => (Array.isArray(each) ? each : [each])).map(String)
		const array = sql`${JSON.stringify(values)}::text::jsonb`
		const textArray = sql`array(select jsonb_array_elements_text(${array}))`
		if (filter.op === 'isAnyOf') return sql`${c} = any(${textArray})`
		return filter.op === 'hasAnyOf' ? sql`${c} && ${textArray}` : sql`${c} @> ${textArray}`
	}
	const value = valueOf(filter.value)
	if (textLike.has(column.type)) {
		const v = String(value).toLowerCase()
		switch (filter.op) {
			case 'is':
				return sql`lower(${c}) = ${v}`
			case 'isNot':
				return sql`(${c} is null or lower(${c}) <> ${v})`
			case 'contains':
				return sql`strpos(lower(${c}), ${v}) > 0`
			case 'notContains':
				return sql`(${c} is null or strpos(lower(${c}), ${v}) = 0)`
		}
	}
	const typed = valueFromJson(column.type, sql`${JSON.stringify(value)}::text::jsonb`)
	// "is" on a date and time means that day, on the viewer's calendar.
	const dayOf = (instant: SQL) => sql`(${instant} at time zone ${zone})::date`
	const left = column.type === 'dateTime' && filter.op === 'is' ? dayOf(c) : c
	const right = column.type === 'dateTime' && filter.op === 'is' ? dayOf(typed) : typed
	const comparisons: Partial<Record<Operator, SQL>> = {
		is: sql`${left} = ${right}`,
		eq: sql`${left} = ${right}`,
		isNot: sql`(${left} is null or ${left} <> ${right})`,
		neq: sql`(${left} is null or ${left} <> ${right})`,
		lt: sql`${left} < ${right}`,
		before: sql`${left} < ${right}`,
		lte: sql`${left} <= ${right}`,
		onOrBefore: sql`${left} <= ${right}`,
		gt: sql`${left} > ${right}`,
		after: sql`${left} > ${right}`,
		gte: sql`${left} >= ${right}`,
		onOrAfter: sql`${left} >= ${right}`
	}
	const comparison = comparisons[filter.op]
	if (!comparison) throw new TableError(422, `"${column.name}" can't be filtered with "${filter.op}"`)
	return comparison
}

const systemSorts: Record<string, SQL> = {
	id: sql`t.id`,
	createdAt: sql`t.created_at`,
	modifiedAt: sql`t.modified_at`
}

const whereSql = (table: TableMeta, query: ListQuery) => {
	const conditions = (query.filters ?? []).map((filter) => filterSql(table, filter, query.timeZone))
	const search = query.search?.trim().toLowerCase()
	if (search) {
		const parts = table.columns.filter(physical).map((column) => sql`${col(column)}::text`)
		conditions.push(sql`strpos(lower(concat_ws(' ', ${sql.join([...parts, sql`t.flagged_values::text`], sql`, `)})), ${search}) > 0`)
	}
	return conditions.length ? sql`where ${sql.join(conditions, sql` and `)}` : sql``
}

const orderSql = (table: TableMeta, sorts: Sort[] = []) => {
	const parts = sorts.map(({ column, direction }) => {
		const dir = direction === 'desc' ? sql`desc` : sql`asc`
		if (systemSorts[column]) return sql`${systemSorts[column]} ${dir}`
		const found = columnNamed(table, column)
		if (!physical(found)) throw new TableError(422, `"${found.name}" can't be sorted`)
		const expr = textLike.has(found.type) ? sql`lower(${col(found)})` : col(found)
		return sql`${expr} ${dir} nulls last`
	})
	parts.push(sql`t.id asc`)
	return sql`order by ${sql.join(parts, sql`, `)}`
}

export const listRecords = async (db: Db, table: TableMeta, query: ListQuery) => {
	const limit = Math.min(Math.max(query.limit ?? 100, 1), 5000)
	const offset = Math.max(query.offset ?? 0, 0)
	const where = whereSql(table, query)
	const order = orderSql(table, query.sorts)
	const links = await linkedTables(db, table)
	const [found, [{ total }]] = await Promise.all([
		rows(db, sql`${selectRecords(table, links)} ${where} ${order} limit ${limit} offset ${offset}`),
		rows<{ total: number }>(db, sql`select count(*)::int as total from ${tableIdentifier(table)} t ${where}`)
	])
	return { records: found.map((row) => toRecord(table, row)), total: Number(total) }
}

export const getRecord = async (db: Pick<Db, 'execute' | 'select'>, table: TableMeta, recordId: number, lock = false) => {
	const links = await linkedTables(db, table)
	const [row] = await rows(db, sql`${selectRecords(table, links)} where t.id = ${recordId} ${lock ? sql`for update of t` : sql``}`)
	return row ? toRecord(table, row) : undefined
}

// ── Writing ─────────────────────────────────────────────────────────────────

export type Write = { values?: Record<string, unknown>; flagged?: Record<string, unknown> }

// A value, or a record title for a link, or the column's error.
const parseValue = async (tx: Tx, column: Column, raw: unknown) => {
	const parsed = registry[column.type].parse(raw, column.settings)
	if (column.type !== 'link' || raw === null || raw === undefined || raw === '') return parsed
	const target = await loadTable(tx, column.settings.linkTableId!)
	if (!target) return { ok: false as const, reason: 'links to a table that no longer exists' }
	if (parsed.ok) {
		const [exists] = await rows(tx, sql`select 1 from ${tableIdentifier(target)} where id = ${parsed.value}`)
		if (exists) return parsed
	}
	// A title instead of an id: match it in the linked table.
	const title = titleColumn(target)
	if (typeof raw === 'string' && title && physical(title)) {
		const matches = await rows<{ id: number }>(
			tx,
			sql`select id from ${tableIdentifier(target)} where lower(${id(title.dbName)}::text) = lower(${raw.trim()}) order by id limit 2`
		)
		if (matches.length === 1) return { ok: true as const, value: Number(matches[0].id) }
		if (matches.length > 1) return { ok: false as const, reason: `matches more than one record in ${target.name}` }
	}
	return { ok: false as const, reason: `is not a record in ${target.name}` }
}

// Turns a request's values and flags into column updates. A flagged value that
// turns out to fit is stored as a value.
const resolveWrite = async (tx: Tx, table: TableMeta, write: Write) => {
	const updates = new Map<Column, { value: Value; flag: string | null }>()
	for (const [key, raw] of Object.entries(write.values ?? {})) {
		const column = columnNamed(table, key)
		if (column.type === 'attachment') throw new TableError(422, `"${column.name}": add files in the form`)
		const parsed = await parseValue(tx, column, raw)
		if (!parsed.ok) throw new TableError(422, `${column.name} ${parsed.reason}`, { column: column.dbName })
		updates.set(column, { value: parsed.value, flag: null })
	}
	for (const [key, raw] of Object.entries(write.flagged ?? {})) {
		const column = columnNamed(table, key)
		if (updates.has(column)) throw new TableError(422, `"${column.name}" is both a value and a flagged value`)
		if (column.type === 'attachment') throw new TableError(422, `"${column.name}": add files in the form`)
		if (raw === null || raw === undefined || String(raw).trim() === '') {
			updates.set(column, { value: null, flag: null })
			continue
		}
		const text = String(raw)
		const parsed = await parseValue(tx, column, text)
		updates.set(column, parsed.ok ? { value: parsed.value, flag: null } : { value: null, flag: text })
	}
	return updates
}

const constraintColumn = (table: TableMeta, constraint: string | undefined) => {
	const match = constraint ? /^t\d+_c(\d+)_(\w+)$/.exec(constraint) : null
	return match ? { column: table.columns.find(({ id: columnId }) => columnId === Number(match[1])), kind: match[2] } : undefined
}

// A database refusal as a plain message about the column (never the row's data).
const explain = async (table: TableMeta, error: unknown, updates?: Map<Column, { value: Value }>) => {
	const failure = postgresFailure(error) as { errno?: string; constraint?: string } | undefined
	if (!failure) return undefined
	const found = constraintColumn(table, failure.constraint)
	const name = found?.column?.name ?? 'A value'
	switch (failure.errno) {
		case '23505': {
			if (failure.constraint?.endsWith('request_id_key')) return undefined
			const value = found?.column && updates?.get(found.column)?.value
			return new TableError(422, `${name} must be unique${value !== undefined && value !== null ? `: "${registry[found!.column!.type].format(value, found!.column!.settings)}" is already used` : ''}`, {
				column: found?.column?.dbName
			})
		}
		case '23503':
			return found?.kind === 'link'
				? new TableError(422, `${name} is not a record in the linked table`, { column: found.column?.dbName })
				: new TableError(409, 'Records in another table link to this one: change or delete them first')
		case '23514':
			return new TableError(422, found?.kind === 'required' ? `${name} is required` : `${name} is not allowed`, { column: found?.column?.dbName })
		default:
			return undefined
	}
}

const historyValue = (value: Value, flag: string | null) => (flag !== null ? { flagged: flag } : value)

const recordHistory = (tx: Tx, table: TableMeta, recordId: number, userId: number, action: string, changes: Record<string, unknown>) =>
	tx.execute(
		sql`insert into record_history (table_id, record_id, user_id, action, changes) values (${table.id}, ${recordId}, ${userId}, ${action}, ${JSON.stringify(changes)}::text::jsonb)`
	)

const requiredMissing = (table: TableMeta, state: (column: Column) => { value: Value; flag: string | null }) => {
	for (const column of table.columns) {
		if (!column.required || !physical(column)) continue
		const { value, flag } = state(column)
		if ((value === null || (Array.isArray(value) && !value.length)) && flag === null)
			throw new TableError(422, `${column.name} is required`, { column: column.dbName })
	}
}

export const createRecord = async (db: Db, table: TableMeta, write: Write & { requestId?: string }, userId: number) => {
	let updates: Map<Column, { value: Value; flag: string | null }> | undefined
	try {
		return await db.transaction(async (tx) => {
			if (write.requestId) {
				const [again] = await rows<{ id: number }>(tx, sql`select id from ${tableIdentifier(table)} where request_id = ${write.requestId}`)
				if (again) return { record: (await getRecord(tx, table, Number(again.id)))!, created: false }
			}
			updates = await resolveWrite(tx, table, write)
			// Defaults for columns not given.
			for (const column of table.columns) {
				if (updates.has(column) || !physical(column) || column.defaultValue === null) continue
				const parsed = await parseValue(tx, column, column.defaultValue)
				if (parsed.ok) updates.set(column, { value: parsed.value, flag: null })
			}
			requiredMissing(table, (column) => updates!.get(column) ?? { value: null, flag: null })
			const flags: Record<string, string> = {}
			const names: SQL[] = [sql`created_by`, sql`modified_by`, sql`flagged_values`, sql`request_id`]
			for (const [column, { flag }] of updates) if (flag !== null) flags[column.id] = flag
			const values: SQL[] = [sql`${userId}`, sql`${userId}`, sql`${JSON.stringify(flags)}::text::jsonb`, sql`${write.requestId ?? null}::uuid`]
			for (const [column, { value }] of updates) {
				if (!physical(column)) continue
				names.push(sql`${id(column.dbName)}`)
				values.push(valueFromJson(column.type, sql`${JSON.stringify(value)}::text::jsonb`))
			}
			const [inserted] = await rows<{ id: number }>(
				tx,
				sql`insert into ${tableIdentifier(table)} (${sql.join(names, sql`, `)}) values (${sql.join(values, sql`, `)}) returning id`
			)
			const changes: Record<string, unknown> = {}
			for (const [column, { value, flag }] of updates) if (value !== null || flag !== null) changes[column.id] = { to: historyValue(value, flag) }
			await recordHistory(tx, table, Number(inserted.id), userId, 'created', changes)
			return { record: (await getRecord(tx, table, Number(inserted.id)))!, created: true }
		})
	} catch (error) {
		throw (await explain(table, error, updates)) ?? error
	}
}

const sameValue = (a: Value, b: Value) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export const updateRecord = async (db: Db, table: TableMeta, recordId: number, write: Write & { version?: number }, userId: number) => {
	let updates: Map<Column, { value: Value; flag: string | null }> | undefined
	try {
		return await db.transaction(async (tx) => {
			const current = await getRecord(tx, table, recordId, true)
			if (!current) throw new TableError(404, 'Record not found')
			if (write.version !== undefined && write.version !== current.version)
				throw new TableError(409, 'Someone else changed this record since you loaded it', { current })
			updates = await resolveWrite(tx, table, write)
			const state = (column: Column) =>
				updates!.get(column) ?? { value: current.values[column.dbName] ?? null, flag: current.flagged[column.dbName] ?? null }
			requiredMissing(table, state)
			const changes: Record<string, unknown> = {}
			const sets: SQL[] = []
			let flagged = sql`flagged_values`
			for (const [column, { value, flag }] of updates) {
				const before = { value: current.values[column.dbName] ?? null, flag: current.flagged[column.dbName] ?? null }
				if (sameValue(before.value, value) && before.flag === flag) continue
				changes[column.id] = { from: historyValue(before.value, before.flag), to: historyValue(value, flag) }
				if (physical(column)) sets.push(sql`${id(column.dbName)} = ${valueFromJson(column.type, sql`${JSON.stringify(value)}::text::jsonb`)}`)
				flagged =
					flag === null
						? sql`(${flagged}) - ${String(column.id)}`
						: sql`jsonb_set(${flagged}, ${`{${column.id}}`}::text[], to_jsonb(${flag}::text))`
			}
			// Nothing actually changed (a repeat of a save that already happened): no new version.
			if (!Object.keys(changes).length) return current
			sets.push(sql`flagged_values = ${flagged}`, sql`version = version + 1`, sql`modified_at = now()`, sql`modified_by = ${userId}`)
			await tx.execute(sql`update ${tableIdentifier(table)} set ${sql.join(sets, sql`, `)} where id = ${recordId}`)
			await recordHistory(tx, table, recordId, userId, 'changed', changes)
			return (await getRecord(tx, table, recordId))!
		})
	} catch (error) {
		throw (await explain(table, error, updates)) ?? error
	}
}

export const deleteRecord = async (db: Db, table: TableMeta, recordId: number, userId: number) => {
	try {
		await db.transaction(async (tx) => {
			const [deleted] = await rows(tx, sql`delete from ${tableIdentifier(table)} where id = ${recordId} returning id`)
			if (!deleted) throw new TableError(404, 'Record not found')
			await tx.execute(sql`delete from record_comments where table_id = ${table.id} and record_id = ${recordId}`)
			await tx.execute(sql`delete from record_files where table_id = ${table.id} and record_id = ${recordId}`)
			await recordHistory(tx, table, recordId, userId, 'deleted', {})
		})
	} catch (error) {
		throw (await explain(table, error)) ?? error
	}
}
