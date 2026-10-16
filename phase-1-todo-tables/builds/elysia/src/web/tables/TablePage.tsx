import { type ColumnDef, getCoreRowModel, useReactTable } from '@tanstack/react-table'
import { ArrowDownUp, Columns3, Download, EyeOff, Filter as FilterIcon, Plus, Search, Trash2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { type Operator, operatorLabels, registry, unaryOperators } from '../../shared/field-types'

import { ViewLink } from '../Shell'
import type { View } from '../view'
import { api, type DataColumn, type DataRecord, type DataTable, type Filter, records, type Sort, type ViewSettings, viewerTimeZone } from './client'
import { Grid } from './Grid'
import { RecordSheet } from './RecordSheet'
import { csvOf, download, downloadWorkbook, workbookOf } from './spreadsheet'

// A table's page (change 07): its toolbar, the grid and the record form.

type Props = {
	table: DataTable
	tables: DataTable[]
	view: View
	go: (view: View) => void
	onStatus: (message: string | null) => void
}

const PAGE = 500

export function TablePage({ table, tables, view, go, onStatus }: Props) {
	const [settings, setSettings] = useState<ViewSettings | null>(null)
	const [loaded, setLoaded] = useState<DataRecord[]>([])
	const [total, setTotal] = useState(0)
	const [loading, setLoading] = useState(true)
	const [failed, setFailed] = useState(false)
	const [open, setOpenState] = useState<DataRecord | 'new' | null>(null)
	// What opened the form (a row number, New record), so closing it returns the keyboard there.
	const opener = useRef<HTMLElement | null>(null)
	const setOpen = (next: DataRecord | 'new' | null) => {
		if (next !== null && open === null) opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
		setOpenState(next)
	}
	const [search, setSearch] = useState('')
	const linkTargets = useMemo(() => new Map(tables.map((each) => [each.id, each])), [tables])

	// My arrangement of this table, then its records.
	useEffect(() => {
		let current = true
		setSettings(null)
		api.tables({ id: table.id })
			.view.get()
			.then(({ data }) => {
				if (!current) return
				const saved = data ?? {}
				setSettings(saved)
				setSearch(saved.search ?? '')
			})
		return () => {
			current = false
		}
	}, [table.id])

	const filters = (settings?.filters ?? []) as Filter[]
	const sorts = (settings?.sorts ?? []) as Sort[]
	const query = (offset: number) => ({
		filter: filters.length ? JSON.stringify(filters.filter((filter) => complete(filter))) : undefined,
		sort: sorts.length ? JSON.stringify(sorts) : undefined,
		q: settings?.search || undefined,
		timeZone: viewerTimeZone(),
		limit: PAGE,
		offset
	})

	const loadFrom = async (offset: number) => {
		setLoading(true)
		const result = await records(table).get({ query: query(offset) })
		setLoading(false)
		if (!result.data) return setFailed(true)
		setFailed(false)
		setTotal(result.data.total)
		setLoaded((current) => (offset ? [...current, ...result.data.records] : result.data.records))
	}

	const arrangement = JSON.stringify([settings?.filters, settings?.sorts, settings?.search, table.schemaVersion])
	useEffect(() => {
		if (settings) void loadFrom(0)
	}, [arrangement, settings !== null])

	// Saving my arrangement, shortly after the last change.
	const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
	const arrange = (change: Partial<ViewSettings>) => {
		setSettings((current) => {
			const next = { ...(current ?? {}), ...change }
			clearTimeout(saveTimer.current)
			saveTimer.current = setTimeout(() => void api.tables({ id: table.id }).view.put(next), 300)
			return next
		})
	}
	useEffect(() => {
		if (!settings || (settings.search ?? '') === search) return
		const timer = setTimeout(() => arrange({ search }), 250)
		return () => clearTimeout(timer)
	}, [search])

	// Column order, visibility and widths are TanStack Table state.
	const columnDefs = useMemo<ColumnDef<DataRecord>[]>(
		() => table.columns.map((column) => ({ id: column.dbName, header: column.name, size: 170, minSize: 60 })),
		[table.columns]
	)
	const order = useMemo(() => {
		const saved = (settings?.order ?? []).filter((name) => table.columns.some((column) => column.dbName === name))
		return [...saved, ...table.columns.map((column) => column.dbName).filter((name) => !saved.includes(name))]
	}, [settings?.order, table.columns])
	const hidden = settings?.hidden ?? []
	const grid = useReactTable({
		data: loaded,
		columns: columnDefs,
		getCoreRowModel: getCoreRowModel(),
		state: {
			columnOrder: order,
			columnVisibility: Object.fromEntries(hidden.map((name) => [name, false])),
			columnSizing: settings?.widths ?? {}
		}
	})
	const visible = grid
		.getVisibleLeafColumns()
		.map((column) => table.columns.find(({ dbName }) => dbName === column.id))
		.filter((column): column is DataColumn => column !== undefined)

	const move = (name: string, by: -1 | 1) => {
		const shown = visible.map((column) => column.dbName)
		const at = shown.indexOf(name)
		const target = shown[at + by]
		if (target === undefined) return
		const next = order.filter((each) => each !== name)
		next.splice(next.indexOf(target) + (by > 0 ? 1 : 0), 0, name)
		arrange({ order: next })
	}
	const reorder = (name: string, before: string) => {
		const next = order.filter((each) => each !== name)
		next.splice(next.indexOf(before), 0, name)
		arrange({ order: next })
	}

	const replace = (record: DataRecord) => setLoaded((current) => current.map((each) => (each.id === record.id ? record : each)))

	// The current view: its filters, sort and visible columns, formatted by type.
	const exportView = async (format: 'xlsx' | 'csv') => {
		onStatus('Preparing the export…')
		const rows: DataRecord[] = []
		for (let offset = 0; ; offset += 5000) {
			const result = await records(table).get({ query: { ...query(offset), limit: 5000 } })
			if (!result.data) return onStatus("Couldn't export: the records couldn't be loaded")
			rows.push(...result.data.records)
			if (rows.length >= result.data.total || !result.data.records.length) break
		}
		const columns = visible.map(({ name, type, settings: columnSettings }) => ({ name, type, settings: columnSettings }))
		const data = rows.map((record) => ({
			values: visible.map((column) => (record.values[column.dbName] ?? null) as never),
			links: visible.map((column) => record.links[column.dbName]),
			flags: visible.map((column) => record.flagged[column.dbName])
		}))
		const name = `${table.name} ${new Date().toISOString().slice(0, 10)}`
		if (format === 'xlsx') downloadWorkbook(`${name}.xlsx`, workbookOf(table.name, columns, data))
		else download(`${name}.csv`, new Blob([csvOf(columns, data)], { type: 'text/csv;charset=utf-8' }))
		onStatus(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'}`)
	}

	return (
		<section aria-labelledby="view-heading" className="flex min-h-[calc(100svh-8rem)] flex-col gap-3">
			<div className="flex flex-wrap items-baseline gap-2">
				<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
					{table.name}
				</h2>
				<span className="text-xs text-muted-foreground">{table.module.name}</span>
			</div>
			<div role="toolbar" aria-label={`${table.name} toolbar`} className="flex flex-wrap items-center gap-2">
				<FilterButton table={table} filters={filters} onChange={(next) => arrange({ filters: next as ViewSettings['filters'] })} />
				<SortButton table={table} sorts={sorts} onChange={(next) => arrange({ sorts: next })} />
				<HideButton table={table} hidden={hidden} onChange={(next) => arrange({ hidden: next })} />
				<div className="relative">
					<Search aria-hidden="true" className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" />
					<Input aria-label="Search" placeholder="Search" className="h-8 w-44 pl-7" value={search} onChange={(event) => setSearch(event.target.value)} />
				</div>
				<span className="text-sm text-muted-foreground" aria-live="polite">
					{total} row{total === 1 ? '' : 's'}
				</span>
				<span className="ml-auto flex flex-wrap gap-2">
					<Button type="button" size="sm" onClick={() => setOpen('new')}>
						<Plus aria-hidden="true" /> New record
					</Button>
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button type="button" variant="outline" size="sm">
								<Download aria-hidden="true" /> Export
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuItem onSelect={() => exportView('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
							<DropdownMenuItem onSelect={() => exportView('csv')}>CSV (.csv)</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
					<Button type="button" variant="outline" size="sm" asChild>
						<ViewLink view={{ kind: 'tableImport', id: table.id }} current={view} go={go}>
							<Upload aria-hidden="true" /> Import
						</ViewLink>
					</Button>
					<Button type="button" variant="outline" size="sm" asChild>
						<ViewLink view={{ kind: 'tableColumns', id: table.id }} current={view} go={go}>
							<Columns3 aria-hidden="true" /> Columns
						</ViewLink>
					</Button>
				</span>
			</div>
			{failed ? (
				<p role="alert" className="text-sm text-destructive">
					Couldn't load the records. Reload the page to try again.
				</p>
			) : settings === null ? (
				<p role="status" className="text-sm text-muted-foreground">
					Loading…
				</p>
			) : (
				<Grid
					key={table.id}
					table={table}
					columns={visible}
					widths={Object.fromEntries(visible.map((column) => [column.dbName, grid.getColumn(column.dbName)?.getSize() ?? 170]))}
					linkTargets={linkTargets}
					records={loaded}
					total={total}
					loading={loading}
					onLoadMore={() => void loadFrom(loaded.length)}
					onRecord={replace}
					onRecordAdded={(record) => {
						setLoaded((current) => [...current, record])
						setTotal((current) => current + 1)
					}}
					onRecordRemoved={(id) => {
						setLoaded((current) => current.filter((each) => each.id !== id))
						setTotal((current) => current - 1)
					}}
					onOpen={setOpen}
					onResize={(name, width) => arrange({ widths: { ...(settings.widths ?? {}), [name]: width } })}
					onMove={move}
					onReorder={reorder}
					onHide={(name) => arrange({ hidden: [...hidden, name] })}
					onSort={(name, direction) => arrange({ sorts: [{ column: name, direction }] })}
					onStatus={onStatus}
				/>
			)}
			<RecordSheet
				table={table}
				linkTargets={linkTargets}
				record={open}
				onClose={() => setOpen(null)}
				returnFocus={() => {
					const target = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('[role="grid"] [tabindex="0"]')
					target?.focus({ preventScroll: true })
					return target !== null && target !== undefined
				}}
				onSaved={(record, created) => {
					if (created) {
						setLoaded((current) => [...current, record])
						setTotal((current) => current + 1)
						onStatus(`Added ${record.title ? `“${record.title}”` : 'a record'}`)
					} else {
						replace(record)
						if (open !== null && open !== 'new' && open.id === record.id) setOpen(record)
						onStatus(`Saved ${record.title ? `“${record.title}”` : 'the record'}`)
					}
				}}
			/>
		</section>
	)
}

const complete = (filter: Filter) => unaryOperators.includes(filter.op) || (filter.value !== undefined && filter.value !== '')

function FilterButton({ table, filters, onChange }: { table: DataTable; filters: Filter[]; onChange: (filters: Filter[]) => void }) {
	const usable = table.columns
	const describe = (filter: Filter) => {
		const column = table.columns.find(({ dbName }) => dbName === filter.column)
		return column ? `${column.name} ${operatorLabels[filter.op]}${unaryOperators.includes(filter.op) ? '' : ` ${Array.isArray(filter.value) ? filter.value.join(', ') : (filter.value ?? '')}`}` : ''
	}
	const active = filters.filter(complete)
	const update = (index: number, change: Partial<Filter>) => onChange(filters.map((filter, each) => (each === index ? { ...filter, ...change } : filter)))
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button type="button" variant={active.length ? 'default' : 'outline'} size="sm">
					<FilterIcon aria-hidden="true" /> {active.length === 1 ? describe(active[0]) : active.length ? `${active.length} filters` : 'Filter'}
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-[min(34rem,calc(100vw-2rem))]">
				<div className="flex flex-col gap-2">
					<p className="text-xs text-muted-foreground">Rows must match every condition.</p>
					{filters.map((filter, index) => {
						const column = table.columns.find(({ dbName }) => dbName === filter.column) ?? usable[0]
						const operators = registry[column.type].operators
						const needsValue = !unaryOperators.includes(filter.op)
						return (
							<div key={index} role="group" aria-label={`Condition ${index + 1}`} className="flex flex-wrap items-center gap-1.5">
								<NativeSelect
									aria-label="Column"
									value={column.dbName}
									onChange={(event) => {
										const next = table.columns.find(({ dbName }) => dbName === event.target.value)!
										update(index, { column: next.dbName, op: registry[next.type].operators[0], value: undefined })
									}}
								>
									{usable.map((each) => (
										<NativeSelectOption key={each.id} value={each.dbName}>
											{each.name}
										</NativeSelectOption>
									))}
								</NativeSelect>
								<NativeSelect aria-label="Condition" value={filter.op} onChange={(event) => update(index, { op: event.target.value as Operator })}>
									{operators.map((op) => (
										<NativeSelectOption key={op} value={op}>
											{operatorLabels[op]}
										</NativeSelectOption>
									))}
								</NativeSelect>
								{needsValue &&
									(column.type === 'singleChoice' && filter.op !== 'isAnyOf' ? (
										<NativeSelect aria-label="Value" value={String(filter.value ?? '')} onChange={(event) => update(index, { value: event.target.value })}>
											<NativeSelectOption value="">Choose…</NativeSelectOption>
											{(column.settings.options ?? []).map(({ value }) => (
												<NativeSelectOption key={value} value={value}>
													{value}
												</NativeSelectOption>
											))}
										</NativeSelect>
									) : (
										<Input
											aria-label="Value"
											className="h-8 w-40"
											type={column.type === 'date' ? 'date' : 'text'}
											placeholder={['isAnyOf', 'hasAnyOf', 'hasAllOf'].includes(filter.op) ? 'a, b, c' : 'Value'}
											value={Array.isArray(filter.value) ? filter.value.join(', ') : String(filter.value ?? '')}
											onChange={(event) =>
												update(index, {
													value: ['isAnyOf', 'hasAnyOf', 'hasAllOf'].includes(filter.op)
														? event.target.value.split(',').map((part) => part.trim()).filter(Boolean)
														: event.target.value
												})
											}
										/>
									))}
								<Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove condition ${index + 1}`} onClick={() => onChange(filters.filter((_, each) => each !== index))}>
									<Trash2 aria-hidden="true" />
								</Button>
							</div>
						)
					})}
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="self-start"
						onClick={() => onChange([...filters, { column: usable[0].dbName, op: registry[usable[0].type].operators[0] }])}
					>
						<Plus aria-hidden="true" /> Add condition
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	)
}

function SortButton({ table, sorts, onChange }: { table: DataTable; sorts: Sort[]; onChange: (sorts: Sort[]) => void }) {
	const sortable = table.columns.filter((column) => registry[column.type].sqlType(column.settings))
	const name = (dbName: string) => table.columns.find((column) => column.dbName === dbName)?.name ?? dbName
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button type="button" variant={sorts.length ? 'default' : 'outline'} size="sm">
					<ArrowDownUp aria-hidden="true" /> {sorts.length ? `Sorted by ${sorts.map((sort) => `${name(sort.column)}${sort.direction === 'desc' ? ' ↓' : ''}`).join(', then ')}` : 'Sort'}
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-[min(26rem,calc(100vw-2rem))]">
				<div className="flex flex-col gap-2">
					{sorts.map((sort, index) => (
						<div key={index} role="group" aria-label={`Sort level ${index + 1}`} className="flex items-center gap-1.5">
							<span className="w-12 text-xs text-muted-foreground">{index ? 'then by' : 'Sort by'}</span>
							<NativeSelect
								aria-label="Sort column"
								value={sort.column}
								onChange={(event) => onChange(sorts.map((each, at) => (at === index ? { ...each, column: event.target.value } : each)))}
							>
								{sortable.map((column) => (
									<NativeSelectOption key={column.id} value={column.dbName}>
										{column.name}
									</NativeSelectOption>
								))}
							</NativeSelect>
							<NativeSelect
								aria-label="Direction"
								value={sort.direction}
								onChange={(event) => onChange(sorts.map((each, at) => (at === index ? { ...each, direction: event.target.value as Sort['direction'] } : each)))}
							>
								<NativeSelectOption value="asc">Ascending</NativeSelectOption>
								<NativeSelectOption value="desc">Descending</NativeSelectOption>
							</NativeSelect>
							<Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove sort level ${index + 1}`} onClick={() => onChange(sorts.filter((_, each) => each !== index))}>
								<Trash2 aria-hidden="true" />
							</Button>
						</div>
					))}
					<Button
						type="button"
						variant="outline"
						size="sm"
						className="self-start"
						onClick={() => onChange([...sorts, { column: sortable.find((column) => !sorts.some((sort) => sort.column === column.dbName))?.dbName ?? sortable[0].dbName, direction: 'asc' }])}
					>
						<Plus aria-hidden="true" /> Add sort
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	)
}

function HideButton({ table, hidden, onChange }: { table: DataTable; hidden: string[]; onChange: (hidden: string[]) => void }) {
	return (
		<Popover>
			<PopoverTrigger asChild>
				<Button type="button" variant={hidden.length ? 'default' : 'outline'} size="sm">
					<EyeOff aria-hidden="true" /> {hidden.length ? `${hidden.length} hidden` : 'Hide fields'}
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-64">
				<fieldset className="flex flex-col gap-1.5">
					<legend className="mb-1 text-xs text-muted-foreground">Shown columns</legend>
					{table.columns.map((column) => (
						<label key={column.id} className="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								className="size-4"
								checked={!hidden.includes(column.dbName)}
								onChange={(event) => onChange(event.target.checked ? hidden.filter((name) => name !== column.dbName) : [...hidden, column.dbName])}
							/>
							{column.name}
						</label>
					))}
				</fieldset>
			</PopoverContent>
		</Popover>
	)
}
