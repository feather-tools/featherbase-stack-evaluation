import { eq, sql, type SQL } from 'drizzle-orm'
import { type ColumnSettings, type FieldType, fieldTypes, registry, type Value } from '../../shared/field-types'
import type { Db } from '../db'
import { dataColumns, dataTables, tableModules } from '../schema'
import {
	type Column,
	isReservedSchema,
	loadTable,
	systemColumns,
	type TableMeta,
	tableIdentifier,
	titleColumn,
	toDbName,
	uniqueDbName
} from './meta'

// Changes to real tables (change 07). Every operation runs in the caller's
// transaction, so the DDL and the metadata change together or not at all.

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

// A refused change: its status and a plain message (and, for rehearsals, details).
export class TableError extends Error {
	constructor(
		readonly status: 400 | 404 | 409 | 422,
		message: string,
		readonly details?: Record<string, unknown>
	) {
		super(message)
	}
}

export type ColumnSpec = {
	name: string
	type: FieldType
	required?: boolean
	unique?: boolean
	defaultValue?: string | null
	description?: string | null
	settings?: ColumnSettings
}

const id = (name: string) => sql.identifier(name)
const rows = async <T = Record<string, unknown>>(tx: Tx, query: SQL) => (await tx.execute(query)) as unknown as T[]

// One table's changes at a time, whoever makes them.
const lockTable = (tx: Tx, tableId: number) => tx.execute(sql`select pg_advisory_xact_lock(8107, ${tableId})`)

// ── Checking a column's definition ──────────────────────────────────────────

const cleanName = (name: string, what: string) => {
	const trimmed = name.trim()
	if (!trimmed) throw new TableError(422, `${what} can't be blank`)
	if (trimmed.length > 100) throw new TableError(422, `${what} is too long: at most 100 characters`)
	if (/[\r\n]/.test(trimmed)) throw new TableError(422, `${what} can't contain line breaks`)
	return trimmed
}

const checkSpec = async (tx: Tx, spec: ColumnSpec, others: { name: string }[]) => {
	const name = cleanName(spec.name, 'A column name')
	if (!fieldTypes.includes(spec.type)) throw new TableError(422, `"${name}" has an unknown type`)
	if (others.some((other) => other.name.toLowerCase() === name.toLowerCase()))
		throw new TableError(422, `There is already a column called "${name}"`)
	const settings: ColumnSettings = {}
	if (spec.type === 'singleChoice' || spec.type === 'multipleChoice') {
		const options = (spec.settings?.options ?? []).map((option) => ({ ...option, value: option.value.trim() })).filter((option) => option.value)
		if (!options.length) throw new TableError(422, `"${name}" needs at least one option`)
		const seen = new Set<string>()
		for (const { value } of options) {
			if (seen.has(value.toLowerCase())) throw new TableError(422, `"${name}" has the option "${value}" twice`)
			seen.add(value.toLowerCase())
		}
		settings.options = options.map(({ value, colour }) => (colour ? { value, colour } : { value }))
	}
	if (spec.type === 'currency') settings.currency = spec.settings?.currency?.trim() || '₹'
	if (spec.type === 'link') {
		const target = spec.settings?.linkTableId
		if (!target) throw new TableError(422, `"${name}" needs the table it links to`)
		const [found] = await rows(tx, sql`select id from data_tables where id = ${target}`)
		if (!found) throw new TableError(422, `"${name}" links to a table that doesn't exist`)
		settings.linkTableId = target
	}
	if (spec.type === 'attachment' && (spec.unique || spec.defaultValue)) throw new TableError(422, `"${name}": attachments can't be unique or have a default`)
	let defaultValue: string | null = spec.defaultValue?.toString().trim() || null
	if (defaultValue !== null) {
		const parsed = registry[spec.type].parse(defaultValue, settings)
		if (!parsed.ok) throw new TableError(422, `The default for "${name}" ${parsed.reason}`)
	}
	return {
		name,
		type: spec.type,
		required: Boolean(spec.required) && spec.type !== 'attachment',
		unique: Boolean(spec.unique),
		defaultValue,
		description: spec.description?.trim() || null,
		settings
	}
}

// ── The physical column ─────────────────────────────────────────────────────

const constraintName = (tableId: number, columnId: number, kind: string) => `t${tableId}_c${columnId}_${kind}`

const linkTarget = async (tx: Tx, settings: ColumnSettings) => {
	const target = settings.linkTableId ? await loadTable(tx, settings.linkTableId) : undefined
	if (!target) throw new TableError(422, 'The linked table no longer exists')
	return target
}

// Adds the column and its constraints (type check, required, unique, link).
const addPhysicalColumn = async (tx: Tx, table: TableMeta, column: Column, as = column.dbName) => {
	const info = registry[column.type]
	const sqlType = info.sqlType(column.settings)
	if (!sqlType) return
	const target = tableIdentifier(table)
	await tx.execute(sql`alter table ${target} add column ${id(as)} ${sql.raw(sqlType)}`)
}

const addConstraints = async (tx: Tx, table: TableMeta, column: Column) => {
	const info = registry[column.type]
	if (!info.sqlType(column.settings)) return
	const target = tableIdentifier(table)
	const col = `"${column.dbName}"`
	const check = info.check?.(col, column.settings)
	if (check) await tx.execute(sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'type'))} check (${sql.raw(check)})`)
	if (column.required)
		await tx.execute(
			sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'required'))} check (${id(column.dbName)} is not null or flagged_values ? ${sql.raw(`'${column.id}'`)})`
		)
	if (column.unique) await tx.execute(sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'unique'))} unique (${id(column.dbName)})`)
	if (column.type === 'link') {
		const other = await linkTarget(tx, column.settings)
		await tx.execute(
			sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'link'))} foreign key (${id(column.dbName)}) references ${tableIdentifier(other)} (id) on delete restrict`
		)
	}
}

const dropConstraints = async (tx: Tx, table: TableMeta, column: Column, kinds = ['type', 'required', 'unique', 'link']) => {
	for (const kind of kinds)
		await tx.execute(sql`alter table ${tableIdentifier(table)} drop constraint if exists ${id(constraintName(table.id, column.id, kind))}`)
}

// A jsonb value (x.val) as the column's SQL type, for bulk writes.
export const valueFromJson = (type: FieldType, json: SQL): SQL => {
	switch (type) {
		case 'number':
		case 'percent':
			return sql`(${json} #>> '{}')::numeric`
		case 'currency':
			return sql`(${json} #>> '{}')::numeric(18,2)`
		case 'wholeNumber':
		case 'link':
			return sql`(${json} #>> '{}')::bigint`
		case 'yesNo':
			return sql`(${json} #>> '{}')::boolean`
		case 'date':
			return sql`(${json} #>> '{}')::date`
		case 'dateTime':
			return sql`(${json} #>> '{}')::timestamptz`
		case 'multipleChoice':
			return sql`(case when jsonb_typeof(${json}) = 'array' then array(select jsonb_array_elements_text(${json})) end)`
		default:
			return sql`(${json} #>> '{}')`
	}
}

// Writes values and flags for many records at once: [{ id, val, flag }].
// `val` null with `flag` set keeps the flagged text; `flag` null clears it.
export const writeColumn = async (
	tx: Tx,
	table: TableMeta,
	column: Column,
	updates: { id: number; val: Value; flag: string | null }[],
	as = column.dbName
) => {
	for (let start = 0; start < updates.length; start += 500) {
		const batch = JSON.stringify(updates.slice(start, start + 500))
		await tx.execute(sql`
			update ${tableIdentifier(table)} as t set
				${id(as)} = ${valueFromJson(column.type, sql`x.val`)},
				flagged_values = case when x.flag is null then t.flagged_values - ${String(column.id)}
					else jsonb_set(t.flagged_values, ${`{${column.id}}`}::text[], to_jsonb(x.flag)) end
			from jsonb_to_recordset(${batch}::text::jsonb) as x(id bigint, val jsonb, flag text)
			where t.id = x.id`)
	}
}

// ── Modules and tables ──────────────────────────────────────────────────────

export const ensureModule = async (tx: Tx, rawName: string) => {
	const name = cleanName(rawName, 'A module name')
	const [existing] = await tx.select().from(tableModules).where(sql`lower(${tableModules.name}) = lower(${name})`)
	if (existing) return existing
	const taken = (await rows<{ nspname: string }>(tx, sql`select nspname from pg_namespace`)).map(({ nspname }) => nspname)
	let schemaName = toDbName(name)
	if (isReservedSchema(schemaName)) schemaName = `${schemaName}_module`
	// Never an existing schema: another module's, or one that isn't a module at all.
	schemaName = uniqueDbName(schemaName, taken)
	await tx.execute(sql`create schema ${id(schemaName)}`)
	const [created] = await tx.insert(tableModules).values({ name, schemaName }).returning()
	return created
}

export type NewTable = { name: string; module: string; columns: ColumnSpec[]; titleColumn?: number }

export const createTable = async (tx: Tx, spec: NewTable, userId: number) => {
	const name = cleanName(spec.name, 'A table name')
	if (!spec.columns.length) throw new TableError(422, 'A table needs at least one column')
	const module = await ensureModule(tx, spec.module)
	const siblings = await tx.select({ name: dataTables.name, dbName: dataTables.dbName }).from(dataTables).where(eq(dataTables.moduleId, module.id))
	if (siblings.some((sibling) => sibling.name.toLowerCase() === name.toLowerCase()))
		throw new TableError(422, `"${module.name}" already has a table called "${name}"`)
	const dbName = uniqueDbName(name, siblings.map(({ dbName }) => dbName))
	const [created] = await tx.insert(dataTables).values({ moduleId: module.id, name, dbName, createdById: userId }).returning()
	await tx.execute(sql`
		create table ${id(module.schemaName)}.${id(dbName)} (
			id bigint generated always as identity primary key,
			created_at timestamptz not null default now(),
			created_by bigint references public.users (id) on delete set null,
			modified_at timestamptz not null default now(),
			modified_by bigint references public.users (id) on delete set null,
			version integer not null default 1,
			flagged_values jsonb not null default '{}',
			request_id uuid unique
		)`)
	const table = (await loadTable(tx, created.id))!
	const added: Column[] = []
	for (const columnSpec of spec.columns) added.push(await insertColumn(tx, table, columnSpec, added))
	const title = added[spec.titleColumn ?? 0] ?? added.find(({ type }) => type !== 'attachment')
	await tx.update(dataTables).set({ titleColumnId: title?.id ?? null }).where(eq(dataTables.id, created.id))
	return (await loadTable(tx, created.id))!
}

// Metadata row, physical column and constraints, for a table that has no records yet
// or a column that has no data to check.
const insertColumn = async (tx: Tx, table: TableMeta, spec: ColumnSpec, others: Column[]) => {
	const clean = await checkSpec(tx, spec, others)
	const dbName = uniqueDbName(clean.name, others.map(({ dbName }) => dbName), systemColumns)
	const [row] = await tx
		.insert(dataColumns)
		.values({ tableId: table.id, ...clean, dbName, position: others.length })
		.returning()
	const column: Column = { ...clean, id: row.id, dbName, position: row.position }
	await addPhysicalColumn(tx, table, column)
	await addConstraints(tx, table, column)
	return column
}

const bumpVersion = (tx: Tx, tableId: number) =>
	tx.update(dataTables).set({ schemaVersion: sql`${dataTables.schemaVersion} + 1` }).where(eq(dataTables.id, tableId))

const columnOf = (table: TableMeta, columnId: number) => {
	const column = table.columns.find(({ id }) => id === columnId)
	if (!column) throw new TableError(404, 'Column not found')
	return column
}

const recordCount = async (tx: Tx, table: TableMeta) =>
	Number((await rows<{ n: number }>(tx, sql`select count(*)::int as n from ${tableIdentifier(table)}`))[0].n)

// ── Column operations ───────────────────────────────────────────────────────

export const addColumn = async (tx: Tx, tableId: number, spec: ColumnSpec) => {
	await lockTable(tx, tableId)
	const table = await mustLoad(tx, tableId)
	const clean = await checkSpec(tx, spec, table.columns)
	const records = await recordCount(tx, table)
	if (clean.required && records && clean.defaultValue === null)
		throw new TableError(422, `"${clean.name}" is required, so its ${records} existing record${records === 1 ? '' : 's'} need a default value`)
	const dbName = uniqueDbName(clean.name, table.columns.map(({ dbName }) => dbName), systemColumns)
	const [row] = await tx
		.insert(dataColumns)
		.values({ tableId, ...clean, dbName, position: table.columns.length })
		.returning()
	const column: Column = { ...clean, id: row.id, dbName, position: row.position }
	await addPhysicalColumn(tx, table, column)
	if (clean.defaultValue !== null && records && registry[column.type].sqlType(column.settings)) {
		const parsed = registry[column.type].parse(clean.defaultValue, column.settings)
		if (parsed.ok)
			await tx.execute(sql`update ${tableIdentifier(table)} set ${id(dbName)} = ${valueFromJson(column.type, sql`${JSON.stringify(parsed.value)}::text::jsonb`)}`)
	}
	await addConstraints(tx, table, column)
	await bumpVersion(tx, tableId)
	return column
}

export const renameColumn = async (tx: Tx, tableId: number, columnId: number, rawName: string) => {
	await lockTable(tx, tableId)
	const table = await mustLoad(tx, tableId)
	const column = columnOf(table, columnId)
	const name = cleanName(rawName, 'A column name')
	if (table.columns.some((other) => other.id !== columnId && other.name.toLowerCase() === name.toLowerCase()))
		throw new TableError(422, `There is already a column called "${name}"`)
	const dbName = uniqueDbName(name, table.columns.filter(({ id }) => id !== columnId).map(({ dbName }) => dbName), systemColumns)
	if (dbName !== column.dbName && registry[column.type].sqlType(column.settings))
		await tx.execute(sql`alter table ${tableIdentifier(table)} rename column ${id(column.dbName)} to ${id(dbName)}`)
	await tx.update(dataColumns).set({ name, dbName }).where(eq(dataColumns.id, columnId))
	await bumpVersion(tx, tableId)
	return { ...column, name, dbName }
}

export const moveColumn = async (tx: Tx, tableId: number, columnId: number, toIndex: number) => {
	await lockTable(tx, tableId)
	const table = await mustLoad(tx, tableId)
	columnOf(table, columnId)
	const order = table.columns.filter(({ id }) => id !== columnId)
	order.splice(Math.max(0, Math.min(order.length, toIndex)), 0, columnOf(table, columnId))
	for (const [position, column] of order.entries())
		await tx.update(dataColumns).set({ position }).where(eq(dataColumns.id, column.id))
	await bumpVersion(tx, tableId)
}

// Stored values as the text a person would see, for a parser that can't read them natively.
const asRaw = (value: unknown, from: Column): unknown => {
	if (value === null || value === undefined) return null
	return registry[from.type].format(value as Value, from.settings)
}

type Conversion = {
	converts: number
	flags: { recordId: number; title: string; value: string; reason: string }[]
	// Records left with no value at all (for "required").
	empties: number[]
}

// Every record's value for the column, re-read with the new type (and settings).
// Values that won't convert are kept, flagged. Nothing is written when dryRun.
const convertColumn = async (tx: Tx, table: TableMeta, column: Column, next: Column, dryRun: boolean): Promise<Conversion> => {
	const title = titleColumn(table)
	const titleExpr = title && title.id !== column.id && registry[title.type].sqlType(title.settings) ? sql`${id(title.dbName)}::text` : sql`null`
	const current = await rows<{ id: number; v: unknown; f: string | null; title: string | null }>(
		tx,
		sql`select id, to_jsonb(${id(column.dbName)}) as v, flagged_values ->> ${String(column.id)} as f, ${titleExpr} as title from ${tableIdentifier(table)} order by id`
	)
	const target = registry[next.type]
	const updates: { id: number; val: Value; flag: string | null }[] = []
	const result: Conversion = { converts: 0, flags: [], empties: [] }
	for (const row of current) {
		const raw = row.f ?? row.v
		if (raw === null || raw === undefined) {
			updates.push({ id: Number(row.id), val: null, flag: null })
			result.empties.push(Number(row.id))
			continue
		}
		let parsed = target.parse(raw, next.settings)
		if (!parsed.ok && row.f === null) {
			const text = asRaw(raw, column)
			const again = target.parse(text, next.settings)
			if (again.ok) parsed = again
		}
		if (parsed.ok && next.type === 'link' && parsed.value !== null) {
			const other = await linkTarget(tx, next.settings)
			const [exists] = await rows(tx, sql`select 1 from ${tableIdentifier(other)} where id = ${parsed.value}`)
			if (!exists) parsed = { ok: false, reason: `is not a record in ${other.name}` }
		}
		if (parsed.ok && parsed.value === null) {
			result.empties.push(Number(row.id))
			updates.push({ id: Number(row.id), val: null, flag: null })
		} else if (parsed.ok) {
			result.converts++
			updates.push({ id: Number(row.id), val: parsed.value, flag: null })
		} else {
			const text = row.f ?? String(asRaw(raw, column))
			result.flags.push({ recordId: Number(row.id), title: row.title ?? `#${row.id}`, value: text, reason: parsed.reason })
			updates.push({ id: Number(row.id), val: null, flag: text })
		}
	}
	if (next.unique) {
		const seen = new Map<string, number>()
		for (const update of updates) {
			if (update.val === null) continue
			const key = JSON.stringify(update.val)
			if (seen.has(key)) throw new TableError(422, `"${column.name}" can't be unique: ${registry[next.type].format(update.val, next.settings)} is used more than once`)
			seen.set(key, update.id)
		}
	}
	if (dryRun) return result
	const temporary = `__retype_${column.id}`
	await dropConstraints(tx, table, column)
	await addPhysicalColumn(tx, table, next, temporary)
	await writeColumn(tx, table, next, updates, temporary)
	if (registry[column.type].sqlType(column.settings)) await tx.execute(sql`alter table ${tableIdentifier(table)} drop column ${id(column.dbName)}`)
	await tx.execute(sql`alter table ${tableIdentifier(table)} rename column ${id(temporary)} to ${id(next.dbName)}`)
	await addConstraints(tx, table, next)
	return result
}

export type ColumnChange = {
	type?: FieldType
	required?: boolean
	unique?: boolean
	defaultValue?: string | null
	description?: string | null
	settings?: ColumnSettings
}

// Type, options, link target, required, unique, default or description.
// A rehearsal (dryRun) says what would convert and what would be flagged or refused.
export const changeColumn = async (tx: Tx, tableId: number, columnId: number, change: ColumnChange, dryRun: boolean) => {
	await lockTable(tx, tableId)
	const table = await mustLoad(tx, tableId)
	const column = columnOf(table, columnId)
	const type = change.type ?? column.type
	if ((type === 'attachment') !== (column.type === 'attachment') && type !== column.type)
		throw new TableError(422, `"${column.name}" can't change to or from Attachment`)
	const clean = await checkSpec(
		tx,
		{
			name: column.name,
			type,
			required: change.required ?? column.required,
			unique: change.unique ?? column.unique,
			defaultValue: change.defaultValue === undefined ? column.defaultValue : change.defaultValue,
			description: change.description === undefined ? column.description : change.description,
			settings: change.settings ?? (type === column.type ? column.settings : {})
		},
		table.columns.filter(({ id }) => id !== columnId)
	)
	const next: Column = { ...column, ...clean }
	const retype =
		next.type !== column.type || JSON.stringify(next.settings) !== JSON.stringify(column.settings)
	// Required: every record needs a value (or a flagged one). Checked before any change is made.
	if (next.required && registry[next.type].sqlType(next.settings)) {
		const empty = await rows<{ id: number }>(
			tx,
			sql`select id from ${tableIdentifier(table)} where ${id(column.dbName)} is null and not flagged_values ? ${String(column.id)} order by id limit 50`
		)
		if (empty.length && !column.required)
			throw new TableError(422, `"${column.name}" can't be required: ${empty.length}${empty.length === 50 ? '+' : ''} record(s) have no value`, {
				recordIds: empty.map((row) => Number(row.id))
			})
	}
	let conversion: Conversion | undefined
	if (retype) conversion = await convertColumn(tx, table, column, next, dryRun)
	if (next.unique && !column.unique && !retype && registry[next.type].sqlType(next.settings)) {
		const duplicates = await rows<{ value: string; n: number }>(
			tx,
			sql`select ${id(column.dbName)}::text as value, count(*)::int as n from ${tableIdentifier(table)} where ${id(column.dbName)} is not null group by 1 having count(*) > 1 limit 20`
		)
		if (duplicates.length)
			throw new TableError(422, `"${column.name}" can't be unique: ${duplicates.map(({ value }) => `"${value}"`).join(', ')} ${duplicates.length === 1 ? 'is' : 'are'} used more than once`, {
				duplicates
			})
	}
	if (dryRun) return { column: next, conversion: conversion ?? null }
	if (!retype) {
		await dropConstraints(tx, table, column, ['required', 'unique'])
		await addRequiredUnique(tx, table, next)
	}
	await tx
		.update(dataColumns)
		.set({ type: next.type, required: next.required, unique: next.unique, defaultValue: next.defaultValue, description: next.description, settings: next.settings })
		.where(eq(dataColumns.id, columnId))
	await bumpVersion(tx, tableId)
	return { column: next, conversion: conversion ?? null }
}

const addRequiredUnique = async (tx: Tx, table: TableMeta, column: Column) => {
	if (!registry[column.type].sqlType(column.settings)) return
	const target = tableIdentifier(table)
	if (column.required)
		await tx.execute(
			sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'required'))} check (${id(column.dbName)} is not null or flagged_values ? ${sql.raw(`'${column.id}'`)})`
		)
	if (column.unique) await tx.execute(sql`alter table ${target} add constraint ${id(constraintName(table.id, column.id, 'unique'))} unique (${id(column.dbName)})`)
}

// What removing it destroys: how many records have a value (or a flagged one).
export const removeColumn = async (tx: Tx, tableId: number, columnId: number, confirm: string | undefined, dryRun: boolean) => {
	await lockTable(tx, tableId)
	const table = await mustLoad(tx, tableId)
	const column = columnOf(table, columnId)
	if (table.columns.length === 1) throw new TableError(422, 'A table needs at least one column')
	const physical = registry[column.type].sqlType(column.settings)
	const [{ n }] = physical
		? await rows<{ n: number }>(
				tx,
				sql`select count(*)::int as n from ${tableIdentifier(table)} where ${id(column.dbName)} is not null or flagged_values ? ${String(column.id)}`
			)
		: await rows<{ n: number }>(tx, sql`select count(*)::int as n from record_files where column_id = ${columnId}`)
	const loses = { column: column.name, values: Number(n) }
	if (dryRun) return loses
	if (confirm?.trim() !== column.name) throw new TableError(422, `Type the column's name, "${column.name}", to remove it and its ${Number(n)} value(s)`, loses)
	if (physical) await tx.execute(sql`alter table ${tableIdentifier(table)} drop column ${id(column.dbName)}`)
	await tx.execute(sql`update ${tableIdentifier(table)} set flagged_values = flagged_values - ${String(column.id)} where flagged_values ? ${String(column.id)}`)
	await tx.delete(dataColumns).where(eq(dataColumns.id, columnId))
	if (table.titleColumnId === columnId) {
		const rest = table.columns.filter(({ id }) => id !== columnId)
		await tx.update(dataTables).set({ titleColumnId: rest.find(({ type }) => type !== 'attachment')?.id ?? null }).where(eq(dataTables.id, tableId))
	}
	const remaining = table.columns.filter(({ id }) => id !== columnId)
	for (const [position, other] of remaining.entries()) await tx.update(dataColumns).set({ position }).where(eq(dataColumns.id, other.id))
	await bumpVersion(tx, tableId)
	return loses
}

export const setTitleColumn = async (tx: Tx, tableId: number, columnId: number) => {
	const table = await mustLoad(tx, tableId)
	columnOf(table, columnId)
	await tx.update(dataTables).set({ titleColumnId: columnId }).where(eq(dataTables.id, tableId))
	await bumpVersion(tx, tableId)
}

export const mustLoad = async (tx: Pick<Db, 'select'>, tableId: number) => {
	const table = await loadTable(tx, tableId)
	if (!table) throw new TableError(404, 'Table not found')
	return table
}

