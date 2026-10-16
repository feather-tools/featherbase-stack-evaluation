import { treaty } from '@elysiajs/eden'
import type { App } from '../../server/app'
import { failure, unreachable } from '../api'
import type { Operator, Value } from '../../shared/field-types'

// The tables' API without Eden's date parsing: a record's values stay exactly
// as the API gives them (Eden would otherwise turn a Text cell holding
// "12/03/2019" into a Date).
export const api = treaty<App>(window.location.origin, { parseDate: false }).api

// Tables (change 07) as the browser sees them. Types come from the server's
// route schemas through Eden, so a changed contract breaks `tsc` here.

export type DataTable = NonNullable<Awaited<ReturnType<typeof api.tables.get>>['data']>[number]
export type DataColumn = DataTable['columns'][number]
type DataRoute = ReturnType<ReturnType<typeof api.data>>
export type DataRecord = NonNullable<Awaited<ReturnType<DataRoute['get']>>['data']>['records'][number]
export type ViewSettings = NonNullable<Awaited<ReturnType<ReturnType<typeof api.tables>['view']['get']>>['data']>
export type Activity = NonNullable<Awaited<ReturnType<ReturnType<ReturnType<typeof api.tables>['records']>['activity']['get']>>['data']>[number]
export type Conversion = NonNullable<NonNullable<Awaited<ReturnType<ReturnType<ReturnType<typeof api.tables>['columns']>['patch']>>['data']>['conversion']>

export type Filter = { column: string; op: Operator; value?: unknown }
export type Sort = { column: string; direction: 'asc' | 'desc' }

// The route for one table's records.
// The viewer's time zone: date-times without one are theirs.
export const viewerTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export const records = (table: Pick<DataTable, 'module' | 'dbName'>) => api.data({ schema: table.module.schemaName })({ table: table.dbName })

// A result that either worked or says why, in words for a person.
export type Outcome<T> = { ok: true; data: T } | { ok: false; status: number; message: string; body?: Record<string, unknown> }

export const outcome = async <T>(
	call: () => Promise<{ data: T | null; error: { value: unknown } | null; status: number; response?: Response }>,
	fallback: string
): Promise<Outcome<T>> => {
	try {
		const result = await call()
		if (result.data !== null && result.data !== undefined && result.status < 300) return { ok: true, data: result.data }
		if (result.status === 204) return { ok: true, data: undefined as T }
		const body = (result.error?.value ?? undefined) as Record<string, unknown> | undefined
		return { ok: false, status: result.status, message: failure(result, fallback).message, body }
	} catch {
		return { ok: false, status: 0, message: unreachable }
	}
}

// Values as a record holds them, and the raw text kept for a flagged one.
export type Cell = { value: Value; flag: string | null }
export const cellOf = (record: Pick<DataRecord, 'values' | 'flagged'>, column: Pick<DataColumn, 'dbName'>): Cell => ({
	value: (record.values[column.dbName] ?? null) as Value,
	flag: record.flagged[column.dbName] ?? null
})
