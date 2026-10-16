import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { ColumnSettings, FieldType } from '../../shared/field-types'
import type { Db } from '../db'
import { dataColumns, dataTables, tableModules } from '../schema'

// Metadata of the tables people create (change 07), and the names used for
// them in the database.

export type Column = {
	id: number
	name: string
	dbName: string
	type: FieldType
	required: boolean
	unique: boolean
	defaultValue: string | null
	description: string | null
	settings: ColumnSettings
	position: number
}

export type TableMeta = {
	id: number
	name: string
	dbName: string
	schemaVersion: number
	titleColumnId: number | null
	module: { id: number; name: string; schemaName: string }
	columns: Column[]
}

// Columns every table has; no field may use these names.
export const systemColumns = ['id', 'created_at', 'created_by', 'modified_at', 'modified_by', 'version', 'flagged_values', 'request_id'] as const

// Lower-case letters, digits and underscores, starting with a letter; at most 50 characters.
export const toDbName = (name: string) => {
	const base = name
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.slice(0, 50)
		.replace(/_+$/, '')
	if (!base) return 'field'
	return /^[a-z]/.test(base) ? base : `f_${base}`.slice(0, 50)
}

// A name not in `taken` (and not a system name), adding _2, _3… as needed.
export const uniqueDbName = (name: string, taken: Iterable<string>, reserved: readonly string[] = []) => {
	const used = new Set([...taken, ...reserved])
	const base = toDbName(name)
	if (!used.has(base)) return base
	for (let n = 2; ; n++) {
		const candidate = `${base.slice(0, 46)}_${n}`
		if (!used.has(candidate)) return candidate
	}
}

// Schemas that are never a module's.
const reservedSchemas = ['public', 'drizzle', 'information_schema']
export const isReservedSchema = (name: string) => reservedSchemas.includes(name) || name.startsWith('pg_')

const qualified = (schemaName: string, dbName: string) => sql`${sql.identifier(schemaName)}.${sql.identifier(dbName)}`
export const tableIdentifier = (table: Pick<TableMeta, 'dbName' | 'module'>) => qualified(table.module.schemaName, table.dbName)

type Reader = Pick<Db, 'select'>

// Tables with their columns, in two queries however many there are. (One
// query per table, all at once, is a burst the connection pool can stall on.)
export const loadTables = async (db: Reader, ids?: number[]): Promise<TableMeta[]> => {
	if (ids && !ids.length) return []
	const rows = await db
		.select({
			id: dataTables.id,
			name: dataTables.name,
			dbName: dataTables.dbName,
			schemaVersion: dataTables.schemaVersion,
			titleColumnId: dataTables.titleColumnId,
			module: { id: tableModules.id, name: tableModules.name, schemaName: tableModules.schemaName }
		})
		.from(dataTables)
		.innerJoin(tableModules, eq(dataTables.moduleId, tableModules.id))
		.where(ids ? inArray(dataTables.id, ids) : undefined)
		.orderBy(asc(sql`lower(${tableModules.name})`), asc(sql`lower(${dataTables.name})`))
	if (!rows.length) return []
	const columns = await db
		.select()
		.from(dataColumns)
		.where(inArray(dataColumns.tableId, rows.map(({ id }) => id)))
		.orderBy(asc(dataColumns.position), asc(dataColumns.id))
	return rows.map((row) => ({
		...row,
		columns: columns
			.filter((column) => column.tableId === row.id)
			.map((column) => ({
				id: column.id,
				name: column.name,
				dbName: column.dbName,
				type: column.type as FieldType,
				required: column.required,
				unique: column.unique,
				defaultValue: column.defaultValue,
				description: column.description,
				settings: (column.settings ?? {}) as ColumnSettings,
				position: column.position
			}))
	}))
}

export const loadTable = async (db: Reader, id: number): Promise<TableMeta | undefined> => (await loadTables(db, [id]))[0]

// A table by the names in its API address (/api/data/<schema>/<table>).
export const findTableByPath = async (db: Reader, schemaName: string, dbName: string) => {
	const [row] = await db
		.select({ id: dataTables.id })
		.from(dataTables)
		.innerJoin(tableModules, eq(dataTables.moduleId, tableModules.id))
		.where(and(eq(tableModules.schemaName, schemaName), eq(dataTables.dbName, dbName)))
	return row ? loadTable(db, row.id) : undefined
}

export const listTables = (db: Reader) => loadTables(db)

export const titleColumn = (table: TableMeta) =>
	table.columns.find(({ id }) => id === table.titleColumnId) ?? table.columns.find(({ type }) => type !== 'attachment')
