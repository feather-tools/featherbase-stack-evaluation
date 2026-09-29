import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { registry } from '../../shared/field-types'
import { sentence } from '../api'
import { useDialogReturn } from '../focus'
import { ViewLink } from '../Shell'
import type { View } from '../view'
import { api, type Conversion, type DataColumn, type DataTable, outcome } from './client'
import { blankColumn, type ColumnDraft, ColumnFields, specOf } from './Designer'

// Changing a table without losing data (change 07). Each change is one
// operation; retyping and removing are rehearsed first and say what happens.

type Props = { table: DataTable; tables: DataTable[]; view: View; go: (view: View) => void; onChanged: () => Promise<void>; onStatus: (message: string | null) => void }

const draftOf = (column: DataColumn): ColumnDraft => ({
	key: column.id,
	name: column.name,
	type: column.type,
	required: column.required,
	unique: column.unique,
	defaultValue: column.defaultValue ?? '',
	description: column.description ?? '',
	settings: column.settings,
	include: true
})

// What a rehearsal found, in words.
const conversionText = ({ converts, flags }: Conversion) => {
	const values = (n: number) => `${n} value${n === 1 ? '' : 's'}`
	if (!flags.length) return converts ? `All ${values(converts)} will convert.` : 'The column has no values, so nothing needs converting.'
	return `${values(converts)} will convert. ${flags.length} won't convert; they will be kept as they are and flagged, for you to fix.`
}

type Rehearsal = { column: DataColumn; change: Partial<ColumnDraft>; conversion: Conversion }
type Removal = { column: DataColumn; values: number }

export function ColumnsPage({ table, tables, view, go, onChanged, onStatus }: Props) {
	const [drafts, setDrafts] = useState<Record<number, ColumnDraft>>({})
	const [errors, setErrors] = useState<Record<number, string>>({})
	const [rehearsal, setRehearsal] = useState<Rehearsal | null>(null)
	const [removal, setRemoval] = useState<Removal | null>(null)
	const [confirmName, setConfirmName] = useState('')
	const [adding, setAdding] = useState<ColumnDraft>(() => blankColumn('', 'text'))
	const [addError, setAddError] = useState<string | null>(null)
	// One change at a time: set at once, so a second press while one runs does nothing.
	const workingRef = useRef(false)
	const once =
		<A extends unknown[]>(action: (...args: A) => Promise<unknown>) =>
		async (...args: A) => {
			if (workingRef.current) return
			workingRef.current = true
			try {
				await action(...args)
			} finally {
				workingRef.current = false
			}
		}

	useEffect(() => {
		setDrafts(Object.fromEntries(table.columns.map((column) => [column.id, draftOf(column)])))
		setErrors({})
	}, [table.schemaVersion, table.id])

	const patch = (column: DataColumn, body: Record<string, unknown>) =>
		outcome(() => api.tables({ id: table.id }).columns({ columnId: column.id }).patch(body as never), "Couldn't change the column")

	const done = async (message: string) => {
		await onChanged()
		onStatus(message)
	}

	// Saves one column's edits: a rename, then settings; a type change is rehearsed first.
	const save = async (column: DataColumn, event: FormEvent) => {
		event.preventDefault()
		await saveOnce(column)
	}
	const saveOnce = once(async (column: DataColumn) => {
		const draft = drafts[column.id]
		setErrors(({ [column.id]: _, ...rest }) => rest)
		if (draft.name !== column.name) {
			const renamed = await patch(column, { name: draft.name })
			if (!renamed.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(renamed.message) }))
		}
		const spec = specOf(draft)
		const change: Record<string, unknown> = {}
		if (spec.type !== column.type) change.type = spec.type
		if (spec.required !== column.required) change.required = spec.required
		if (spec.unique !== column.unique) change.unique = spec.unique
		if ((spec.defaultValue ?? null) !== (column.defaultValue ?? null)) change.defaultValue = spec.defaultValue
		if ((spec.description ?? null) !== (column.description ?? null)) change.description = spec.description
		if (JSON.stringify(spec.settings) !== JSON.stringify(column.settings)) change.settings = spec.settings
		if (!Object.keys(change).length) return done(`Saved ${draft.name}`)
		// Rehearse: what converts, and what would be kept flagged.
		const rehearsed = await patch(column, { ...change, dryRun: true })
		if (!rehearsed.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(rehearsed.message) }))
		// A new type always shows what converts first, even when everything does.
		const conversion = rehearsed.data.conversion
		if (conversion && (change.type || conversion.flags.length)) {
			rehearsalReturn.remember()
			return setRehearsal({ column, change, conversion })
		}
		const applied = await patch(column, change)
		if (!applied.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(applied.message) }))
		// Values are rechecked for any settings change, but only a new type converts them.
		const converted = change.type && applied.data.conversion ? applied.data.conversion.converts : null
		await done(`Saved ${draft.name}${converted !== null ? `: ${converted} value${converted === 1 ? '' : 's'} converted` : ''}`)
	})

	// Cancel puts the column's saved type and settings back in the form (a rename already made stays).
	const applying = useRef(false)
	const rehearsalReturn = useDialogReturn()
	const removalReturn = useDialogReturn()
	const cancelRehearsal = () => {
		// The confirm button closes the dialog too; that isn't a cancel.
		if (rehearsal && !applying.current) {
			const { column } = rehearsal
			setDrafts((current) => ({ ...current, [column.id]: { ...draftOf(column), name: current[column.id]?.name ?? column.name } }))
		}
		setRehearsal(null)
	}

	const applyRehearsed = once(async () => {
		if (!rehearsal) return
		const { column, change, conversion } = rehearsal
		applying.current = true
		setRehearsal(null)
		const applied = await patch(column, change).finally(() => (applying.current = false))
		if (!applied.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(applied.message) }))
		await done(`Changed ${column.name}: ${conversion.converts} converted${conversion.flags.length ? `, ${conversion.flags.length} kept and flagged` : ''}`)
	})

	const move = once(async (column: DataColumn, index: number) => {
		const moved = await patch(column, { position: index })
		if (moved.ok) await done(`Moved ${column.name}`)
	})

	const askRemove = async (column: DataColumn) => {
		const rehearsed = await outcome(
			() => api.tables({ id: table.id }).columns({ columnId: column.id }).delete(undefined, { query: { dryRun: 'true' } }),
			"Couldn't check the column"
		)
		if (!rehearsed.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(rehearsed.message) }))
		setConfirmName('')
		removalReturn.remember()
		setRemoval({ column, values: rehearsed.data.values })
	}
	const remove = once(async () => {
		if (!removal) return
		const { column } = removal
		const removed = await outcome(
			() => api.tables({ id: table.id }).columns({ columnId: column.id }).delete(undefined, { query: { confirm: confirmName } }),
			"Couldn't remove the column"
		)
		setRemoval(null)
		if (!removed.ok) return setErrors((current) => ({ ...current, [column.id]: sentence(removed.message) }))
		await done(`Removed ${column.name} and its ${removed.data.values} value${removed.data.values === 1 ? '' : 's'}`)
	})

	const add = (event: FormEvent) => {
		event.preventDefault()
		return addOnce()
	}
	const addOnce = once(async () => {
		setAddError(null)
		const added = await outcome(() => api.tables({ id: table.id }).columns.post(specOf(adding)), "Couldn't add the column")
		if (!added.ok) return setAddError(sentence(added.message))
		setAdding(blankColumn('', 'text'))
		await done(`Added ${adding.name}`)
	})

	return (
		<section aria-labelledby="view-heading" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-baseline gap-2">
				<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
					Columns of {table.name}
				</h2>
				<ViewLink view={{ kind: 'table', id: table.id }} current={view} go={go} className="text-sm underline">
					Back to the table
				</ViewLink>
			</div>
			<p className="text-sm text-muted-foreground">
				Renaming keeps the data. Changing a type shows first what will convert; values that don't are kept and flagged, never discarded.
			</p>
			<ol aria-label="Columns" className="flex flex-col gap-2">
				{table.columns.map((column, index) => {
					const draft = drafts[column.id]
					if (!draft) return null
					const errorId = `column-${column.id}-error`
					return (
						<li key={column.id} aria-label={`Column ${column.name}`} className="rounded-lg border bg-card p-3">
							<form className="flex items-start gap-2" onSubmit={(event) => save(column, event)} aria-describedby={errors[column.id] ? errorId : undefined}>
								<div className="flex flex-col">
									<Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${column.name} up`} disabled={index === 0} onClick={() => move(column, index - 1)}>
										<ArrowUp aria-hidden="true" />
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										aria-label={`Move ${column.name} down`}
										disabled={index === table.columns.length - 1}
										onClick={() => move(column, index + 1)}
									>
										<ArrowDown aria-hidden="true" />
									</Button>
								</div>
								<div className="flex min-w-0 flex-1 flex-col gap-2">
									<ColumnFields
										column={draft}
										tables={tables.filter((each) => each.id !== table.id)}
										idPrefix={`edit-${column.id}`}
										onChange={(update) => setDrafts((current) => ({ ...current, [column.id]: { ...current[column.id], ...update } }))}
									/>
									{errors[column.id] && (
										<p id={errorId} role="alert" className="text-sm text-destructive">
											{errors[column.id]}
										</p>
									)}
									<div className="flex gap-2">
										<Button type="submit" size="sm">
											Save {column.name}
										</Button>
										<Button type="button" size="sm" variant="ghost" onClick={() => setDrafts((current) => ({ ...current, [column.id]: draftOf(column) }))}>
											Undo edits
										</Button>
									</div>
								</div>
								<Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${column.name}`} onClick={() => askRemove(column)}>
									<Trash2 aria-hidden="true" />
								</Button>
							</form>
						</li>
					)
				})}
			</ol>
			<form aria-labelledby="add-column-heading" className="flex flex-col gap-2 rounded-lg border border-dashed p-3" onSubmit={add}>
				<h3 id="add-column-heading" className="text-sm font-semibold">
					Add a column
				</h3>
				<ColumnFields column={adding} tables={tables} idPrefix="add" nameLabel="New column name" onChange={(update) => setAdding((current) => ({ ...current, ...update }))} />
				{addError && (
					<p role="alert" className="text-sm text-destructive">
						{addError}
					</p>
				)}
				<Button type="submit" size="sm" className="self-start" disabled={!adding.name.trim()}>
					Add column
				</Button>
			</form>

			<AlertDialog open={rehearsal !== null} onOpenChange={(open) => !open && cancelRehearsal()}>
				<AlertDialogContent onCloseAutoFocus={rehearsalReturn.onCloseAutoFocus}>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Change {rehearsal?.column.name} to {rehearsal && registry[(rehearsal.change.type ?? rehearsal.column.type) as keyof typeof registry].label}?
						</AlertDialogTitle>
						<AlertDialogDescription>
							{rehearsal && conversionText(rehearsal.conversion)}
						</AlertDialogDescription>
					</AlertDialogHeader>
					{Boolean(rehearsal?.conversion.flags.length) && (
					<ul aria-label="Values that won't convert" className="max-h-48 overflow-y-auto text-sm">
						{rehearsal?.conversion.flags.map((flag) => (
							<li key={flag.recordId}>
								{flag.title}: “{flag.value}” {flag.reason}
							</li>
						))}
					</ul>
					)}
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction onClick={applyRehearsed}>
							{rehearsal?.conversion.flags.length
								? `Change and keep ${rehearsal.conversion.flags.length} flagged`
								: `Change to ${rehearsal && registry[(rehearsal.change.type ?? rehearsal.column.type) as keyof typeof registry].label}`}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<AlertDialog open={removal !== null} onOpenChange={(open) => !open && setRemoval(null)}>
				<AlertDialogContent onCloseAutoFocus={removalReturn.onCloseAutoFocus}>
					<AlertDialogHeader>
						<AlertDialogTitle>Remove {removal?.column.name}?</AlertDialogTitle>
						<AlertDialogDescription>
							{removal?.values
								? `Its ${removal.values} value${removal.values === 1 ? '' : 's'} will be lost. This can't be undone.`
								: 'It has no values, so nothing is lost.'}
						</AlertDialogDescription>
					</AlertDialogHeader>
					<div className="flex flex-col gap-1">
						<Label htmlFor="confirm-name">Type {removal?.column.name} to confirm</Label>
						<Input id="confirm-name" value={confirmName} onChange={(event) => setConfirmName(event.target.value)} />
					</div>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction disabled={confirmName.trim() !== removal?.column.name} onClick={remove}>
							Remove {removal?.column.name}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</section>
	)
}
