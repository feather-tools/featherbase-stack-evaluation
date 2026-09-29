import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { type FieldType, inferType, registry } from '../../shared/field-types'
import { sentence } from '../api'
import { ViewLink } from '../Shell'
import type { View } from '../view'
import { api, type DataTable, outcome, viewerTimeZone } from './client'
import { FailedList } from './Designer'
import { downloadWorkbook, failedRowsWorkbook, guessHeaderRow, headings, readWorkbook, type Sheet } from './spreadsheet'

// Importing a file into an existing table (change 07): map its columns, add or
// update matching rows, dry run, import, and download the rows that failed.

type Props = { table: DataTable; view: View; go: (view: View) => void; onChanged: () => Promise<DataTable | undefined>; onStatus: (message: string | null) => void }

// Where a file column goes: an existing column (its db name), a new column, or nowhere.
type Target = { kind: 'column'; dbName: string } | { kind: 'new'; type: FieldType } | { kind: 'skip' }
type Report = { added: number; updated: number; unchanged: number; failed: { row: number; reason: string }[]; unmatched: { row: number; value: string }[]; dryRun: boolean }

export function ImportPage({ table, view, go, onChanged, onStatus }: Props) {
	const [fileName, setFileName] = useState<string | null>(null)
	const [sheets, setSheets] = useState<Sheet[]>([])
	const [sheetIndex, setSheetIndex] = useState<number | null>(null)
	const [header, setHeader] = useState(0)
	const [targets, setTargets] = useState<Target[]>([])
	const [mode, setMode] = useState<'add' | 'update'>('add')
	const [matchOn, setMatchOn] = useState('')
	const [report, setReport] = useState<Report | null>(null)
	const [problem, setProblem] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)

	const sheet = sheetIndex === null ? null : sheets[sheetIndex]
	const width = sheet ? Math.max(0, ...sheet.rows.map((row) => row.length)) : 0
	const names = sheet ? headings(sheet.rows[header] ?? [], width) : []
	const body = useMemo(
		() =>
			sheet
				? sheet.rows
						.map((row, index) => ({ row, number: index + 1 }))
						.slice(header + 1)
						.filter(({ row }) => row.some((cell) => cell !== null && cell !== ''))
				: [],
		[sheet, header]
	)

	const mapFrom = (rows: Sheet['rows'], headerRow: number) => {
		const count = Math.max(0, ...rows.map((row) => row.length))
		setTargets(
			headings(rows[headerRow] ?? [], count).map((name) => {
				const match = table.columns.find((column) => column.name.toLowerCase() === name.toLowerCase() && column.type !== 'attachment')
				return match ? { kind: 'column', dbName: match.dbName } : { kind: 'skip' }
			})
		)
		setReport(null)
	}
	const choose = (list: Sheet[], index: number) => {
		const headerRow = guessHeaderRow(list[index].rows)
		setSheetIndex(index)
		setHeader(headerRow)
		mapFrom(list[index].rows, headerRow)
	}

	const pick = async (file: File | undefined) => {
		setProblem(null)
		setReport(null)
		if (!file) return
		try {
			const read = await readWorkbook(file)
			setFileName(file.name)
			setSheets(read)
			setSheetIndex(null)
			if (read.length === 1) choose(read, 0)
		} catch {
			setProblem("That file couldn't be read. Use an .xlsx, .xls or .csv file.")
		}
	}

	const mapped = targets.map((target, index) => ({ target, index })).filter(({ target }) => target.kind !== 'skip')
	const columnName = (dbName: string) => table.columns.find((column) => column.dbName === dbName)?.name ?? dbName

	// New columns are added first (so they exist to import into), then the rows go.
	const run = async (dryRun: boolean) => {
		if (!sheet) return
		setProblem(null)
		setBusy(true)
		let current = table
		const mapping: { source: number; column: string }[] = []
		for (const { target, index } of mapped) {
			if (target.kind === 'column') mapping.push({ source: index, column: target.dbName })
			else if (target.kind === 'new') {
				if (dryRun) continue
				const added = await outcome(
					() => api.tables({ id: current.id }).columns.post({ name: names[index], type: target.type, settings: inferType(body.map(({ row }) => row[index])).settings }),
					`Couldn't add the column ${names[index]}`
				)
				if (!added.ok) {
					setBusy(false)
					return setProblem(sentence(added.message))
				}
				current = added.data
				mapping.push({ source: index, column: current.columns.at(-1)!.dbName })
			}
		}
		const result = await outcome(
			() =>
				api.tables({ id: current.id }).import.post({
					rows: body.map(({ row }) => row.map((cell) => (cell === undefined ? null : cell))),
					rowNumbers: body.map(({ number }) => number),
					mapping,
					mode,
					matchOn: mode === 'update' ? matchOn : undefined,
					timeZone: viewerTimeZone(),
					dryRun
				}),
			"Couldn't import"
		)
		setBusy(false)
		if (!dryRun) await onChanged()
		if (!result.ok) return setProblem(sentence(result.message))
		setReport(result.data)
		if (!dryRun) onStatus(`Imported: ${result.data.added} added, ${result.data.updated} updated`)
	}

	const newColumns = mapped.filter(({ target }) => target.kind === 'new').length
	const matchChoices = mapped.filter(({ target }) => target.kind === 'column') as { target: Extract<Target, { kind: 'column' }>; index: number }[]

	return (
		<section aria-labelledby="view-heading" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-baseline gap-2">
				<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
					Import into {table.name}
				</h2>
				<ViewLink view={{ kind: 'table', id: table.id }} current={view} go={go} className="text-sm underline">
					Back to the table
				</ViewLink>
			</div>
			<div className="flex flex-col gap-1">
				<Label htmlFor="import-file">Excel or CSV file</Label>
				<Input id="import-file" type="file" accept=".xlsx,.xls,.csv" onChange={(event) => pick(event.target.files?.[0])} />
			</div>
			{fileName && (
				<div className="flex flex-wrap items-end gap-3">
					{sheets.length > 1 && (
						<div className="flex flex-col gap-1">
							<Label htmlFor="import-sheet">Sheet</Label>
							<NativeSelect id="import-sheet" value={sheetIndex ?? ''} onChange={(event) => event.target.value !== '' && choose(sheets, Number(event.target.value))}>
								<NativeSelectOption value="">Choose a sheet</NativeSelectOption>
								{sheets.map((each, index) => (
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
							<Label htmlFor="import-header">Header row</Label>
							<NativeSelect
								id="import-header"
								value={header}
								onChange={(event) => {
									setHeader(Number(event.target.value))
									mapFrom(sheet.rows, Number(event.target.value))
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
					{sheet && <p className="text-sm text-muted-foreground">{body.length} rows</p>}
				</div>
			)}
			{sheet && (
				<>
					<fieldset className="flex flex-col gap-2">
						<legend className="mb-1 text-sm font-medium">Where each file column goes</legend>
						{names.map((name, index) => {
							const target = targets[index] ?? { kind: 'skip' }
							const value = target.kind === 'column' ? `column:${target.dbName}` : target.kind === 'new' ? 'new' : 'skip'
							const samples = body.map(({ row }) => row[index]).filter((cell) => cell !== null && cell !== '').slice(0, 2)
							return (
								<div key={index} className="flex flex-wrap items-center gap-2 rounded-md border bg-card px-3 py-2">
									<Label htmlFor={`map-${index}`} className="min-w-40 flex-1">
										{name}
										<span className="ml-2 text-xs font-normal text-muted-foreground">{samples.map(String).join(' · ')}</span>
									</Label>
									<NativeSelect
										id={`map-${index}`}
										value={value}
										onChange={(event) => {
											const choice = event.target.value
											const next: Target =
												choice === 'skip'
													? { kind: 'skip' }
													: choice === 'new'
														? { kind: 'new', type: inferType(body.map(({ row }) => row[index])).type }
														: { kind: 'column', dbName: choice.slice('column:'.length) }
											setTargets((current) => current.map((each, at) => (at === index ? next : each)))
											setReport(null)
										}}
									>
										<NativeSelectOption value="skip">Skip</NativeSelectOption>
										{table.columns
											.filter((column) => column.type !== 'attachment')
											.map((column) => (
												<NativeSelectOption key={column.id} value={`column:${column.dbName}`}>
													Into {column.name} ({registry[column.type].label})
												</NativeSelectOption>
											))}
										<NativeSelectOption value="new">Add as a new column</NativeSelectOption>
									</NativeSelect>
									{target.kind === 'new' && (
										<NativeSelect
											aria-label={`Type of the new column ${name}`}
											value={target.type}
											onChange={(event) => setTargets((current) => current.map((each, at) => (at === index ? { kind: 'new', type: event.target.value as FieldType } : each)))}
										>
											{(Object.keys(registry) as FieldType[])
												.filter((type) => !registry[type].formOnly && type !== 'link')
												.map((type) => (
													<NativeSelectOption key={type} value={type}>
														{registry[type].label}
													</NativeSelectOption>
												))}
										</NativeSelect>
									)}
								</div>
							)
						})}
					</fieldset>
					<fieldset className="flex flex-wrap items-center gap-4">
						<legend className="mb-1 text-sm font-medium">Rows</legend>
						<label className="flex items-center gap-1.5 text-sm">
							<input type="radio" name="mode" className="size-4" checked={mode === 'add'} onChange={() => (setMode('add'), setReport(null))} />
							Add them as new rows
						</label>
						<label className="flex items-center gap-1.5 text-sm">
							<input type="radio" name="mode" className="size-4" checked={mode === 'update'} onChange={() => (setMode('update'), setReport(null))} />
							Update rows that match
						</label>
						{mode === 'update' && (
							<div className="flex items-center gap-2">
								<Label htmlFor="match-on">Match on</Label>
								<NativeSelect id="match-on" value={matchOn} onChange={(event) => (setMatchOn(event.target.value), setReport(null))}>
									<NativeSelectOption value="">Choose a column</NativeSelectOption>
									{matchChoices.map(({ target }) => (
										<NativeSelectOption key={target.dbName} value={target.dbName}>
											{columnName(target.dbName)}
										</NativeSelectOption>
									))}
								</NativeSelect>
								<span className="text-xs text-muted-foreground">Blank cells leave existing values alone.</span>
							</div>
						)}
					</fieldset>
					{newColumns > 0 && (
						<p className="text-sm text-muted-foreground">
							{newColumns} new column{newColumns === 1 ? '' : 's'} will be added when you import (the dry run checks the others).
						</p>
					)}
					<div className="flex flex-wrap gap-2">
						<Button type="button" variant="outline" disabled={busy || !mapped.length || (mode === 'update' && !matchOn)} onClick={() => run(true)}>
							Check (dry run)
						</Button>
						<Button type="button" disabled={busy || !mapped.length || (mode === 'update' && !matchOn)} onClick={() => run(false)}>
							Import
						</Button>
					</div>
				</>
			)}
			{problem && (
				<p role="alert" className="text-sm text-destructive">
					{problem}
				</p>
			)}
			{report && (
				<section aria-label={report.dryRun ? 'Dry run' : 'Import result'} className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
					<p role="status">
						<b>{report.dryRun ? 'Dry run:' : 'Imported:'}</b> {report.added} {report.dryRun ? 'to add' : 'added'}, {report.updated}{' '}
						{report.dryRun ? 'to update' : 'updated'}, {report.unchanged} unchanged, {report.unmatched.length} unmatched, {report.failed.length} failed
					</p>
					{report.unmatched.length > 0 && (
						<ul aria-label="Rows with no match" className="max-h-32 overflow-y-auto">
							{report.unmatched.map(({ row, value }) => (
								<li key={row}>
									Row {row}: no record with {columnName(matchOn)} “{value}”
								</li>
							))}
						</ul>
					)}
					{report.failed.length > 0 && <FailedList failed={report.failed} />}
					{!report.dryRun && report.failed.length > 0 && (
						<Button
							type="button"
							variant="outline"
							className="self-start"
							onClick={() =>
								downloadWorkbook(
									`${table.name} failed rows.xlsx`,
									failedRowsWorkbook(names, report.failed.map(({ row, reason }) => ({ row, reason, cells: sheet?.rows[row - 1] ?? [] })))
								)
							}
						>
							Download {report.failed.length} failed row{report.failed.length === 1 ? '' : 's'}
						</Button>
					)}
				</section>
			)}
		</section>
	)
}
