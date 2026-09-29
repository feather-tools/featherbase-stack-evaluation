import { ArrowDown, ArrowUp, CircleAlert, CircleCheck, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { type ChoiceOption, type ColumnSettings, choiceColours, type FieldType, fieldTypes, inferType, MAX_IMPORT_ROWS, registry } from '../../shared/field-types'
import { Pill } from './cells'
import { sentence } from '../api'
import { api, type DataTable, outcome, viewerTimeZone } from './client'
import { downloadWorkbook, failedRowsWorkbook, guessHeaderRow, headings, readWorkbook, type Sheet } from './spreadsheet'

// The table designer (change 07): one review screen for the three ways in.

export type ColumnDraft = {
	key: number
	name: string
	type: FieldType
	required: boolean
	unique: boolean
	defaultValue: string
	// Shown under the field in the form.
	description: string
	settings: ColumnSettings
	// From a file: which file column, and whether to keep it.
	source?: number
	include: boolean
}

let nextKey = 1
export const blankColumn = (name = 'Name', type: FieldType = 'text'): ColumnDraft => ({
	key: nextKey++,
	name,
	type,
	required: false,
	unique: false,
	defaultValue: '',
	description: '',
	settings: {},
	include: true
})

const optionsText = (settings: ColumnSettings) => (settings.options ?? []).map(({ value }) => value).join(', ')
// Options from the typed list, keeping the colour of any that were there before.
const optionsFrom = (text: string, before: ChoiceOption[] = []) =>
	[...new Set(text.split(',').map((part) => part.trim()).filter(Boolean))].map((value) => {
		const colour = before.find((option) => option.value === value)?.colour
		return colour ? { value, colour } : { value }
	})
const colourName = (colour: string) => (colour === 'slate' ? 'Grey' : colour[0].toUpperCase() + colour.slice(1))

// One column's settings: name, type, required, unique, default, and the type's own settings.
export function ColumnFields({
	column,
	tables,
	onChange,
	idPrefix,
	nameLabel = 'Column name'
}: {
	column: ColumnDraft
	tables: DataTable[]
	onChange: (change: Partial<ColumnDraft>) => void
	idPrefix: string
	nameLabel?: string
}) {
	return (
		<div className="flex flex-wrap items-end gap-2">
			<div className="flex min-w-40 flex-1 flex-col gap-1">
				<Label htmlFor={`${idPrefix}-name`} className="text-xs text-muted-foreground">
					{nameLabel}
				</Label>
				<Input id={`${idPrefix}-name`} value={column.name} onChange={(event) => onChange({ name: event.target.value })} />
			</div>
			<div className="flex flex-col gap-1">
				<Label htmlFor={`${idPrefix}-type`} className="text-xs text-muted-foreground">
					Type
				</Label>
				<NativeSelect
					id={`${idPrefix}-type`}
					value={column.type}
					onChange={(event) => {
						const type = event.target.value as FieldType
						onChange({ type, settings: type === 'link' ? { linkTableId: tables[0]?.id } : type === column.type ? column.settings : { ...column.settings } })
					}}
				>
					{fieldTypes.map((type) => (
						<NativeSelectOption key={type} value={type}>
							{registry[type].label}
						</NativeSelectOption>
					))}
				</NativeSelect>
			</div>
			{(column.type === 'singleChoice' || column.type === 'multipleChoice') && (
				<div className="flex min-w-48 flex-1 flex-col gap-1">
					<Label htmlFor={`${idPrefix}-options`} className="text-xs text-muted-foreground">
						Options (comma-separated)
					</Label>
					<Input
						id={`${idPrefix}-options`}
						defaultValue={optionsText(column.settings)}
						onBlur={(event) => onChange({ settings: { ...column.settings, options: optionsFrom(event.target.value, column.settings.options) } })}
					/>
				</div>
			)}
			{(column.type === 'singleChoice' || column.type === 'multipleChoice') && Boolean(column.settings.options?.length) && (
				<fieldset className="flex basis-full flex-wrap items-center gap-x-3 gap-y-1.5">
					<legend className="sr-only">Option colours</legend>
					{column.settings.options!.map((option, index) => (
						<label key={option.value} className="flex items-center gap-1.5 text-xs">
							<Pill column={column} value={option.value} />
							<NativeSelect
								size="sm"
								aria-label={`Colour of ${option.value}`}
								value={option.colour ?? ''}
								onChange={(event) => {
									const options = column.settings.options!.map((each, at) => {
										if (at !== index) return each
										return event.target.value ? { value: each.value, colour: event.target.value } : { value: each.value }
									})
									onChange({ settings: { ...column.settings, options } })
								}}
							>
								<NativeSelectOption value="">Automatic</NativeSelectOption>
								{choiceColours.map((colour) => (
									<NativeSelectOption key={colour} value={colour}>
										{colourName(colour)}
									</NativeSelectOption>
								))}
							</NativeSelect>
						</label>
					))}
				</fieldset>
			)}
			{column.type === 'currency' && (
				<div className="flex w-24 flex-col gap-1">
					<Label htmlFor={`${idPrefix}-currency`} className="text-xs text-muted-foreground">
						Currency
					</Label>
					<Input
						id={`${idPrefix}-currency`}
						value={column.settings.currency ?? '₹'}
						onChange={(event) => onChange({ settings: { ...column.settings, currency: event.target.value } })}
					/>
				</div>
			)}
			{column.type === 'link' && (
				<div className="flex flex-col gap-1">
					<Label htmlFor={`${idPrefix}-link`} className="text-xs text-muted-foreground">
						Links to
					</Label>
					<NativeSelect
						id={`${idPrefix}-link`}
						value={String(column.settings.linkTableId ?? '')}
						onChange={(event) => onChange({ settings: { linkTableId: Number(event.target.value) || undefined } })}
					>
						<NativeSelectOption value="">Choose a table</NativeSelectOption>
						{tables.map((table) => (
							<NativeSelectOption key={table.id} value={table.id}>
								{table.name} ({table.module.name})
							</NativeSelectOption>
						))}
					</NativeSelect>
				</div>
			)}
			{column.type !== 'attachment' && (
				<>
					<label className="flex h-9 items-center gap-1.5 text-sm">
						<input type="checkbox" className="size-4" checked={column.required} onChange={(event) => onChange({ required: event.target.checked })} />
						Required
					</label>
					<label className="flex h-9 items-center gap-1.5 text-sm">
						<input type="checkbox" className="size-4" checked={column.unique} onChange={(event) => onChange({ unique: event.target.checked })} />
						Unique
					</label>
					<div className="flex w-32 flex-col gap-1">
						<Label htmlFor={`${idPrefix}-default`} className="text-xs text-muted-foreground">
							Default
						</Label>
						<Input id={`${idPrefix}-default`} value={column.defaultValue} onChange={(event) => onChange({ defaultValue: event.target.value })} />
					</div>
				</>
			)}
			<div className="flex basis-full flex-col gap-1">
				<Label htmlFor={`${idPrefix}-description`} className="text-xs text-muted-foreground">
					Description
				</Label>
				<Input
					id={`${idPrefix}-description`}
					placeholder="Optional: a hint shown under the field in the form"
					value={column.description}
					onChange={(event) => onChange({ description: event.target.value })}
				/>
			</div>
		</div>
	)
}

export const specOf = (column: ColumnDraft) => ({
	name: column.name,
	type: column.type,
	required: column.required,
	unique: column.unique,
	defaultValue: column.defaultValue.trim() || null,
	description: column.description.trim() || null,
	settings: column.settings
})

type Props = {
	tables: DataTable[]
	onCreated: (table: DataTable) => void
	onOpen: (table: DataTable) => void
	onStatus: (message: string | null) => void
}

type FileState = { name: string; sheets: Sheet[]; sheet: number | null; header: number }
type Result = { table: DataTable; added: number; failed: { row: number; reason: string; cells: Sheet['rows'][number] }[]; header: string[] }

export function Designer({ tables, onCreated, onOpen, onStatus }: Props) {
	const [mode, setMode] = useState('empty')
	const [name, setName] = useState('')
	const [module, setModule] = useState('')
	const [modules, setModules] = useState<string[]>([])
	const [columns, setColumns] = useState<ColumnDraft[]>(() => [blankColumn()])
	const [title, setTitle] = useState(0)
	const [pasted, setPasted] = useState('')
	const [file, setFile] = useState<FileState | null>(null)
	const [fileProblem, setFileProblem] = useState<string | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	// Set at once, so a second press while the table is being made does nothing.
	const busyRef = useRef(false)
	const [result, setResult] = useState<Result | null>(null)

	useEffect(() => {
		api.tables.modules.get().then(({ data }) => {
			if (!data) return
			setModules(data.map(({ name: each }) => each))
			if (data.length === 1) setModule((current) => current || data[0].name)
		})
	}, [])

	const change = (key: number, update: Partial<ColumnDraft>) => setColumns((current) => current.map((column) => (column.key === key ? { ...column, ...update } : column)))
	const move = (index: number, by: number) =>
		setColumns((current) => {
			const next = [...current]
			const [column] = next.splice(index, 1)
			next.splice(Math.max(0, Math.min(next.length, index + by)), 0, column)
			return next
		})

	// A pasted header row, with sample rows under it for suggesting types.
	const usePasted = () => {
		const lines = pasted.split(/\r?\n/).filter((line) => line.trim())
		if (!lines.length) return
		const split = (line: string) => (line.includes('\t') ? line.split('\t') : line.split(','))
		const header = split(lines[0])
		const samples = lines.slice(1).map(split)
		setColumns(
			headings(header, header.length).map((heading, index) => {
				const inferred = samples.length ? inferType(samples.map((row) => row[index])) : { type: 'text' as FieldType, settings: {} }
				return { ...blankColumn(heading, inferred.type), settings: inferred.settings }
			})
		)
		setTitle(0)
	}

	// The file's rows under the chosen header row.
	const sheet = file && file.sheet !== null ? file.sheets[file.sheet] : null
	const width = sheet ? Math.max(0, ...sheet.rows.map((row) => row.length)) : 0
	const dataRows = sheet ? sheet.rows.slice(file!.header + 1).filter((row) => row.some((cell) => cell !== null && cell !== '')) : []
	const rowNumbers = sheet
		? sheet.rows
				.map((row, index) => ({ row, number: index + 1 }))
				.slice(file!.header + 1)
				.filter(({ row }) => row.some((cell) => cell !== null && cell !== ''))
				.map(({ number }) => number)
		: []

	const chooseSheet = (state: FileState, index: number) => {
		const rows = state.sheets[index].rows
		const header = guessHeaderRow(rows)
		setFile({ ...state, sheet: index, header })
		suggestFrom(rows, header)
	}
	const suggestFrom = (rows: Sheet['rows'], header: number) => {
		const count = Math.max(0, ...rows.map((row) => row.length))
		const body = rows.slice(header + 1).filter((row) => row.some((cell) => cell !== null && cell !== ''))
		setColumns(
			headings(rows[header] ?? [], count).map((heading, index) => {
				const inferred = inferType(body.map((row) => row[index]))
				return { ...blankColumn(heading, inferred.type), settings: inferred.settings, source: index }
			})
		)
		setTitle(0)
	}

	const pickFile = async (picked: File | undefined) => {
		setFileProblem(null)
		setResult(null)
		if (!picked) return
		try {
			const sheets = await readWorkbook(picked)
			if (!sheets.length) return setFileProblem('That file has no sheets.')
			const state: FileState = { name: picked.name, sheets, sheet: null, header: 0 }
			if (!name) setName(picked.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/[-_]+/g, ' ').trim())
			// A single sheet is chosen for you; with several, nothing is preselected.
			if (sheets.length === 1) chooseSheet(state, 0)
			else setFile(state)
		} catch {
			setFileProblem("That file couldn't be read. Use an .xlsx, .xls or .csv file.")
		}
	}

	// The dry run: every value parsed by its column's type, required and unique checked.
	const included = columns.filter((column) => column.include)
	const dryRun = useMemo(() => {
		if (!sheet) return null
		const failed: Result['failed'] = []
		const seen = new Map<number, Map<string, number>>()
		dataRows.forEach((row, index) => {
			for (const column of included) {
				if (column.source === undefined || column.type === 'attachment') continue
				const raw = row[column.source]
				const blank = raw === null || raw === undefined || String(raw).trim() === ''
				if (blank) {
					if (column.required && !column.defaultValue) {
						failed.push({ row: rowNumbers[index], reason: `${column.name} is required`, cells: row })
						return
					}
					continue
				}
				if (column.type !== 'link') {
					const parsed = registry[column.type].parse(raw, column.settings)
					if (!parsed.ok) {
						failed.push({ row: rowNumbers[index], reason: `${column.name}: "${raw}" ${parsed.reason}`, cells: row })
						return
					}
					if (column.unique) {
						const key = JSON.stringify(parsed.value)
						const values = seen.get(column.key) ?? new Map()
						seen.set(column.key, values)
						if (values.has(key)) {
							failed.push({ row: rowNumbers[index], reason: `${column.name} "${raw}" is also in row ${values.get(key)}`, cells: row })
							return
						}
						values.set(key, rowNumbers[index])
					}
				}
			}
		})
		return { good: dataRows.length - failed.length, failed }
	}, [sheet, file?.header, columns])

	// More rows than one import takes: said before anything is made.
	const tooManyRows = Boolean(sheet) && dataRows.length > MAX_IMPORT_ROWS

	const misfits = (column: ColumnDraft) => {
		if (column.source === undefined) return null
		const values = dataRows.map((row) => row[column.source!]).filter((value) => value !== null && value !== '')
		const bad = column.type === 'link' ? 0 : values.filter((value) => !registry[column.type].parse(value, column.settings).ok).length
		return { bad, total: values.length }
	}

	const create = async (event: FormEvent) => {
		event.preventDefault()
		setProblem(null)
		if (!included.length) return setProblem('Keep at least one column.')
		if (tooManyRows || busyRef.current) return
		busyRef.current = true
		setBusy(true)
		const titleIndex = Math.max(0, included.findIndex((column) => column.key === columns[title]?.key))
		const withRows = Boolean(sheet && dataRows.length)
		if (withRows) onStatus('Creating the table and importing…')
		// One request: the table and its rows are made together, or not at all.
		const made = await outcome(
			() =>
				api.tables.post({
					name,
					module,
					columns: included.map(specOf),
					titleColumn: titleIndex,
					import: withRows
						? {
								rows: dataRows.map((row) => row.map((cell) => (cell === undefined ? null : cell))),
								rowNumbers,
								sources: included.map((column) => (column.type === 'attachment' ? null : (column.source ?? null))),
								timeZone: viewerTimeZone()
							}
						: undefined
				}),
			"Couldn't create the table"
		)
		busyRef.current = false
		setBusy(false)
		if (!made.ok) {
			onStatus(null)
			return setProblem(sentence(made.message))
		}
		const table = made.data
		onCreated(table)
		if (!sheet || !made.data.imported) {
			onStatus(`Created “${table.name}”`)
			return onOpen(table)
		}
		const { added, failed } = made.data.imported
		const failedRows = failed.map(({ row, reason }) => ({ row, reason, cells: sheet.rows[row - 1] ?? [] }))
		onStatus(`Imported ${added} row${added === 1 ? '' : 's'} into “${table.name}”`)
		setResult({ table, added, failed: failedRows, header: headings(sheet.rows[file!.header] ?? [], width) })
	}

	if (result)
		return (
			<section aria-labelledby="view-heading" className="flex flex-col gap-4">
				<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
					{result.table.name} is ready
				</h2>
				<p className="flex flex-wrap items-center gap-2 text-sm">
					<span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-green-900 dark:bg-green-900 dark:text-green-100">
						<CircleCheck aria-hidden="true" className="size-3.5" /> {result.added} imported
					</span>
					{result.failed.length > 0 && (
						<span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-red-900 dark:bg-red-900 dark:text-red-100">
							<CircleAlert aria-hidden="true" className="size-3.5" /> {result.failed.length} failed
						</span>
					)}
				</p>
				{result.failed.length > 0 && <FailedList failed={result.failed} />}
				<div className="flex flex-wrap gap-2">
					<Button onClick={() => onOpen(result.table)}>Open table</Button>
					{result.failed.length > 0 && (
						<Button
							variant="outline"
							onClick={() => downloadWorkbook(`${result.table.name} failed rows.xlsx`, failedRowsWorkbook(result.header, result.failed))}
						>
							Download {result.failed.length} failed row{result.failed.length === 1 ? '' : 's'}
						</Button>
					)}
				</div>
			</section>
		)

	return (
		<section aria-labelledby="view-heading" className="flex flex-col gap-4">
			<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
				New table
			</h2>
			<Tabs value={mode} onValueChange={setMode}>
				<TabsList>
					<TabsTrigger value="empty">Start empty</TabsTrigger>
					<TabsTrigger value="paste">Paste a header row</TabsTrigger>
					<TabsTrigger value="file">Upload a file</TabsTrigger>
				</TabsList>
				<TabsContent value="empty" className="text-sm text-muted-foreground">
					Add the columns below; the table starts with no rows.
				</TabsContent>
				<TabsContent value="paste" className="flex flex-col gap-2">
					<Label htmlFor="pasted">Header row (sample rows under it help suggest types)</Label>
					<Textarea
						id="pasted"
						rows={4}
						placeholder={'Name\tRating\tActive\nAcme Traders\t4\tYes'}
						value={pasted}
						onChange={(event) => setPasted(event.target.value)}
					/>
					<Button type="button" variant="outline" className="self-start" onClick={usePasted}>
						Use these columns
					</Button>
				</TabsContent>
				<TabsContent value="file" className="flex flex-col gap-3">
					<div className="flex flex-col gap-1">
						<Label htmlFor="file">Excel or CSV file</Label>
						<Input id="file" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => pickFile(event.target.files?.[0])} />
						{fileProblem && (
							<p role="alert" className="text-sm text-destructive">
								{fileProblem}
							</p>
						)}
					</div>
					{file && (
						<div className="flex flex-wrap items-end gap-3">
							{file.sheets.length > 1 && (
								<div className="flex flex-col gap-1">
									<Label htmlFor="sheet">Sheet</Label>
									<NativeSelect id="sheet" value={file.sheet ?? ''} onChange={(event) => event.target.value !== '' && chooseSheet(file, Number(event.target.value))}>
										<NativeSelectOption value="">Choose a sheet</NativeSelectOption>
										{file.sheets.map((each, index) => (
											<NativeSelectOption key={each.name} value={index}>
												{each.name}
												{each.hidden ? ' (hidden)' : ''}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</div>
							)}
							{sheet && (
								<div className="flex flex-col gap-1">
									<Label htmlFor="header-row">Header row</Label>
									<NativeSelect
										id="header-row"
										value={file.header}
										onChange={(event) => {
											const header = Number(event.target.value)
											setFile({ ...file, header })
											suggestFrom(sheet.rows, header)
										}}
									>
										{sheet.rows.slice(0, 10).map((row, index) => (
											<NativeSelectOption key={index} value={index}>
												Row {index + 1}: {row.filter((cell) => cell !== null && cell !== '').slice(0, 3).join(', ') || '(blank)'}
											</NativeSelectOption>
										))}
									</NativeSelect>
								</div>
							)}
							{sheet && <p className="text-sm text-muted-foreground">{dataRows.length} rows under the header</p>}
						</div>
					)}
				</TabsContent>
			</Tabs>

			<form className="flex flex-col gap-4" onSubmit={create}>
				<div className="flex flex-wrap items-end gap-3">
					<div className="flex min-w-56 flex-1 flex-col gap-1">
						<Label htmlFor="table-name">Table name</Label>
						<Input id="table-name" value={name} onChange={(event) => setName(event.target.value)} />
					</div>
					<div className="flex min-w-56 flex-1 flex-col gap-1">
						<Label htmlFor="module">Module</Label>
						<Input id="module" list="modules" value={module} placeholder="Choose or type a new module" onChange={(event) => setModule(event.target.value)} />
						<datalist id="modules">
							{modules.map((each) => (
								<option key={each} value={each} />
							))}
						</datalist>
					</div>
					<div className="flex flex-col gap-1">
						<Label htmlFor="title-column">Title column</Label>
						<NativeSelect id="title-column" value={title} onChange={(event) => setTitle(Number(event.target.value))}>
							{columns.map((column, index) => (
								<NativeSelectOption key={column.key} value={index}>
									{column.name || `Column ${index + 1}`}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</div>
				</div>

				<p className="text-sm text-muted-foreground">
					{sheet ? 'Review each column: the types are suggestions; change any of them.' : 'Columns'}
				</p>
				<ol aria-label="Columns" className="flex flex-col gap-2">
					{columns.map((column, index) => {
						const fit = misfits(column)
						const samples =
							column.source !== undefined
								? dataRows
										.map((row) => row[column.source!])
										.filter((value) => value !== null && value !== '')
										.slice(0, 3)
								: []
						return (
							<li
								key={column.key}
								aria-label={`Column ${index + 1}: ${column.name || 'unnamed'}`}
								className={cn('flex flex-col gap-2 rounded-lg border bg-card p-3', !column.include && 'opacity-60')}
							>
								<div className="flex items-start gap-2">
									<div className="flex flex-col">
										<Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${column.name || 'column'} up`} disabled={index === 0} onClick={() => move(index, -1)}>
											<ArrowUp aria-hidden="true" />
										</Button>
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label={`Move ${column.name || 'column'} down`}
											disabled={index === columns.length - 1}
											onClick={() => move(index, 1)}
										>
											<ArrowDown aria-hidden="true" />
										</Button>
									</div>
									<div className="flex min-w-0 flex-1 flex-col gap-2">
										<ColumnFields column={column} tables={tables} idPrefix={`column-${column.key}`} onChange={(update) => change(column.key, update)} />
										{column.source !== undefined && (
											<div className="flex flex-wrap items-center gap-1.5 text-xs">
												{samples.map((sample, each) => (
													<span key={each} className="max-w-48 truncate rounded-full bg-muted px-2 py-0.5 text-neutral-700 dark:text-neutral-300">
														{String(sample)}
													</span>
												))}
												{fit &&
													(fit.bad ? (
														<span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900 dark:bg-amber-900 dark:text-amber-100">
															{fit.bad} of {fit.total} values don't fit
														</span>
													) : (
														<span className="rounded-full bg-green-100 px-2 py-0.5 text-green-900 dark:bg-green-900 dark:text-green-100">
															All {fit.total} fit
														</span>
													))}
											</div>
										)}
									</div>
									{column.source !== undefined ? (
										<label className="flex items-center gap-1.5 text-sm">
											<input type="checkbox" className="size-4" checked={column.include} onChange={(event) => change(column.key, { include: event.target.checked })} />
											Include
										</label>
									) : (
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											aria-label={`Remove ${column.name || 'column'}`}
											disabled={columns.length === 1}
											onClick={() => setColumns((current) => current.filter((each) => each.key !== column.key))}
										>
											<Trash2 aria-hidden="true" />
										</Button>
									)}
								</div>
							</li>
						)
					})}
				</ol>
				{!sheet && (
					<div className="flex flex-wrap gap-2">
						{(['text', 'number', 'yesNo', 'date', 'singleChoice', 'email', 'link'] as FieldType[]).map((type) => (
							<Button key={type} type="button" variant="outline" size="sm" onClick={() => setColumns((current) => [...current, blankColumn(`New ${registry[type].label.toLowerCase()} column`, type)])}>
								Add {registry[type].label}
							</Button>
						))}
					</div>
				)}
				<p className="text-xs text-muted-foreground">Every table also gets an ID, created and modified (when and by whom), comments and history.</p>

				{dryRun && (
					<section aria-label="Dry run" className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
						<p className="flex flex-wrap items-center gap-2">
							<b>Dry run:</b>
							<span className="rounded-full bg-green-100 px-2 py-0.5 text-green-900 dark:bg-green-900 dark:text-green-100">{dryRun.good} will import</span>
							<span className="rounded-full bg-red-100 px-2 py-0.5 text-red-900 dark:bg-red-900 dark:text-red-100">{dryRun.failed.length} will fail</span>
						</p>
						{dryRun.failed.length > 0 && <FailedList failed={dryRun.failed} />}
						{tooManyRows && (
							<p role="alert" className="text-destructive">
								This file has {dataRows.length.toLocaleString('en-US')} rows; at most {MAX_IMPORT_ROWS.toLocaleString('en-US')} can be imported at once. Split it, then
								import the rest into the table.
							</p>
						)}
					</section>
				)}
				{problem && (
					<p role="alert" className="text-sm text-destructive">
						{problem}
					</p>
				)}
				<div className="flex gap-2">
					<Button type="submit" disabled={busy || tooManyRows || !name.trim() || !module.trim()}>
						{dryRun ? `Create table and import ${dryRun.good} row${dryRun.good === 1 ? '' : 's'}` : 'Create table'}
					</Button>
				</div>
			</form>
		</section>
	)
}

export function FailedList({ failed }: { failed: { row: number; reason: string }[] }) {
	return (
		<ul aria-label="Rows that fail" className="max-h-48 overflow-y-auto text-sm">
			{failed.slice(0, 200).map(({ row, reason }) => (
				<li key={`${row}-${reason}`}>
					Row {row}: {reason}
				</li>
			))}
			{failed.length > 200 && <li className="text-muted-foreground">…and {failed.length - 200} more (download them to see all)</li>}
		</ul>
	)
}
