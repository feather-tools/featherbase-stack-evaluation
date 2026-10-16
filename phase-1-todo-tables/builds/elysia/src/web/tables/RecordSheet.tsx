import { History, MessageSquare, Paperclip, Trash2 } from 'lucide-react'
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
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { registry } from '../../shared/field-types'
import { newRequestId, sentence } from '../api'
import { useDialogReturn } from '../focus'
import { api, type Activity, cellOf, type DataRecord, type DataTable, outcome, records } from './client'
import { formControls, formText } from './cells'

// The side-panel form for one record (change 07): every column with its own
// control and inline errors, the read-only system fields, files, and the
// record's comments and history in one timeline. Empty, it creates a record.

type Props = {
	table: DataTable
	linkTargets: Map<number, DataTable>
	// A record to edit, 'new' to create one, or null when closed.
	record: DataRecord | 'new' | null
	onClose: () => void
	// Puts the keyboard back where the form was opened from; false if it couldn't.
	returnFocus: () => boolean
	onSaved: (record: DataRecord, created: boolean) => void
}

type FileRow = { id: number; columnId: number; fileName: string; contentType: string; size: number }

const when = (iso: string) =>
	new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

export function RecordSheet({ table, linkTargets, record, onClose, returnFocus, onSaved }: Props) {
	const open = record !== null
	const existing = record && record !== 'new' ? record : null
	const [texts, setTexts] = useState<Record<string, string>>({})
	// The texts the form started from, to tell whether anything would be lost on closing.
	const [startTexts, setStartTexts] = useState<Record<string, string>>({})
	const [askDiscard, setAskDiscard] = useState(false)
	const discardReturn = useDialogReturn()
	const [errors, setErrors] = useState<Record<string, string>>({})
	const [problem, setProblem] = useState<string | null>(null)
	const [conflict, setConflict] = useState<DataRecord | null>(null)
	const [saving, setSaving] = useState(false)
	const [activity, setActivity] = useState<Activity[]>([])
	const [comment, setComment] = useState('')
	const [commentError, setCommentError] = useState<string | null>(null)
	// Set at once (not on the next render), so a second press while posting does nothing.
	const postingRef = useRef(false)
	const [posting, setPosting] = useState(false)
	const [files, setFiles] = useState<FileRow[]>([])
	const [requestId, setRequestId] = useState(newRequestId)
	const columns = table.columns

	const startFrom = (from: DataRecord | null) => {
		const start = Object.fromEntries(
			columns.map((column) => {
				const cell = from ? cellOf(from, column) : { value: null, flag: null }
				return [column.dbName, from ? formText(column, cell.value, cell.flag) : (column.defaultValue ?? '')]
			})
		)
		setTexts(start)
		setStartTexts(start)
		setErrors(
			from
				? Object.fromEntries(
						columns
							.filter((column) => from.flagged[column.dbName] !== undefined)
							.map((column) => [column.dbName, `“${from.flagged[column.dbName]}” isn't a valid ${registry[column.type].label.toLowerCase()}`])
					)
				: {}
		)
	}

	const loadActivity = async (id: number) => {
		const result = await api.tables({ id: table.id }).records({ recordId: id }).activity.get()
		if (result.data) setActivity(result.data)
	}
	const loadFiles = async (id: number) => {
		const result = await api.tables({ id: table.id }).records({ recordId: id }).files.get()
		if (result.data) setFiles(result.data)
	}

	useEffect(() => {
		if (!open) return
		startFrom(existing)
		setProblem(null)
		setConflict(null)
		setComment('')
		setCommentError(null)
		setRequestId(newRequestId())
		setActivity([])
		setFiles([])
		if (existing) {
			void loadActivity(existing.id)
			void loadFiles(existing.id)
		}
	}, [open, existing?.id])

	// Closing with unsaved edits (or an unsent comment) asks first; nothing is thrown away silently.
	const unsaved = columns.some((column) => (texts[column.dbName] ?? '') !== (startTexts[column.dbName] ?? '')) || comment.trim() !== ''
	const requestClose = () => {
		if (!unsaved) return onClose()
		discardReturn.remember()
		setAskDiscard(true)
	}

	const save = async (event: FormEvent, version = existing?.version) => {
		event.preventDefault()
		// Each changed field must fit its type: the form says why, and keeps the text.
		const found: Record<string, string> = {}
		const values: Record<string, unknown> = {}
		for (const column of columns) {
			if (column.type === 'attachment') continue
			const text = texts[column.dbName] ?? ''
			const before = existing ? formText(column, cellOf(existing, column).value, cellOf(existing, column).flag) : ''
			if (existing && text === before && existing.flagged[column.dbName] === undefined) continue
			const parsed = registry[column.type].parse(column.type === 'yesNo' && !text ? null : text, column.settings)
			if (!parsed.ok && column.type !== 'link') found[column.dbName] = `“${text}” ${parsed.reason}`
			else if (column.required && (parsed.ok ? parsed.value === null : !text.trim())) found[column.dbName] = `${column.name} is required`
			else values[column.dbName] = parsed.ok ? parsed.value : text
		}
		setErrors(found)
		setProblem(null)
		if (Object.keys(found).length) return
		if (existing && !Object.keys(values).length) return onClose()
		setSaving(true)
		const result = existing
			? await outcome(() => records(table)({ id: existing.id }).patch({ values, version }), "Couldn't save")
			: await outcome(() => records(table).post({ values, requestId }), "Couldn't add the record")
		setSaving(false)
		if (result.ok) {
			setConflict(null)
			onSaved(result.data, !existing)
			if (existing) {
				startFrom(result.data)
				void loadActivity(existing.id)
			} else onClose()
			return
		}
		if (result.status === 409 && result.body?.current) return setConflict(result.body.current as DataRecord)
		const column = typeof result.body?.column === 'string' ? result.body.column : null
		if (column) setErrors({ [column]: sentence(result.message) })
		else setProblem(sentence(result.message))
	}

	const addComment = async (event: FormEvent) => {
		event.preventDefault()
		if (!existing) return
		if (!comment.trim()) return setCommentError("A comment can't be blank")
		if (postingRef.current) return
		postingRef.current = true
		setPosting(true)
		const result = await outcome(() => api.tables({ id: table.id }).records({ recordId: existing.id }).comments.post({ body: comment }), "Couldn't add the comment")
		postingRef.current = false
		setPosting(false)
		if (!result.ok) return setCommentError(sentence(result.message))
		setComment('')
		setCommentError(null)
		void loadActivity(existing.id)
	}

	const addFile = async (columnId: number, file: File) => {
		if (!existing) return
		const result = await outcome(
			() => api.tables({ id: table.id }).records({ recordId: existing.id }).files.post({ columnId, file }),
			"Couldn't attach the file"
		)
		if (!result.ok) return setProblem(sentence(result.message))
		void loadFiles(existing.id)
		const fresh = await records(table)({ id: existing.id }).get()
		if (fresh.data) onSaved(fresh.data, false)
	}
	const removeFile = async (file: FileRow) => {
		if (!existing) return
		await api.tables.files({ id: file.id }).delete()
		void loadFiles(existing.id)
		const fresh = await records(table)({ id: existing.id }).get()
		if (fresh.data) onSaved(fresh.data, false)
	}

	return (
		<Sheet open={open} onOpenChange={(next) => !next && requestClose()}>
			<SheetContent
				side="right"
				className="w-full gap-0 overflow-y-auto sm:max-w-md"
				// It opens from state, not a trigger, so Radix has nowhere to return focus to.
				onCloseAutoFocus={(event) => {
					if (returnFocus()) event.preventDefault()
				}}
			>
				<SheetHeader className="border-b">
					<SheetTitle>{existing ? (existing.title ?? `Record ${existing.id}`) : `New record in ${table.name}`}</SheetTitle>
					<SheetDescription>
						{existing ? `${table.name} · ${table.module.name}` : 'Fill in the fields and choose Create.'}
					</SheetDescription>
				</SheetHeader>
				<form className="flex flex-col gap-4 p-4" onSubmit={(event) => save(event)} noValidate>
					{conflict && (
						<div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
							<p>
								{conflict.modifiedBy?.email ?? 'Someone else'} changed this record since you opened it. Your changes are still in the form.
							</p>
							<div className="mt-2 flex gap-2">
								<Button type="button" size="sm" onClick={(event) => save(event as never, conflict.version)}>
									Save mine anyway
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => {
										onSaved(conflict, false)
										startFrom(conflict)
										setConflict(null)
									}}
								>
									Show theirs
								</Button>
							</div>
						</div>
					)}
					{columns.map((column) => {
						const id = `field-${column.id}`
						const errorId = `${id}-error`
						const error = errors[column.dbName]
						if (column.type === 'attachment')
							return (
								<fieldset key={column.id} className="flex flex-col gap-1.5">
									<legend className="text-sm font-medium">{column.name}</legend>
									{existing ? (
										<>
											<ul className="flex flex-col gap-1 text-sm">
												{files.filter((file) => file.columnId === column.id).map((file) => (
													<li key={file.id} className="flex items-center gap-2">
														<Paperclip aria-hidden="true" className="size-3.5" />
														<a href={`/api/tables/files/${file.id}`} className="truncate underline">
															{file.fileName}
														</a>
														<span className="text-xs text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>
														<Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${file.fileName}`} onClick={() => removeFile(file)}>
															<Trash2 aria-hidden="true" />
														</Button>
													</li>
												))}
											</ul>
											<label className="w-fit cursor-pointer rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
												Add files
												<input
													type="file"
													multiple
													className="sr-only"
													aria-label={`Add files to ${column.name}`}
													onChange={async (event) => {
														for (const file of Array.from(event.target.files ?? [])) await addFile(column.id, file)
														event.target.value = ''
													}}
												/>
											</label>
										</>
									) : (
										<p className="text-xs text-muted-foreground">Add files once the record is created.</p>
									)}
								</fieldset>
							)
						const Control = formControls[column.type]!
						return (
							<div key={column.id} className="flex flex-col gap-1.5">
								<Label id={`${id}-label`} htmlFor={id}>
									{column.name}
									{column.required && <span aria-hidden="true" className="text-destructive"> *</span>}
									<span className="sr-only">{column.required ? ' (required)' : ''}</span>
								</Label>
								<Control
									id={id}
									column={column}
									text={texts[column.dbName] ?? ''}
									onText={(text) => {
										setTexts((current) => ({ ...current, [column.dbName]: text }))
										setErrors(({ [column.dbName]: _, ...rest }) => rest)
									}}
									invalid={Boolean(error)}
									describedBy={error ? errorId : column.description ? `${id}-hint` : undefined}
									linkTarget={column.settings.linkTableId ? linkTargets.get(column.settings.linkTableId) : undefined}
									linkTitle={existing?.links[column.dbName]}
								/>
								{column.description && !error && (
									<p id={`${id}-hint`} className="text-xs text-muted-foreground">
										{column.description}
									</p>
								)}
								{error && (
									<p id={errorId} className="text-xs text-destructive">
										{error}
									</p>
								)}
							</div>
						)
					})}
					{problem && (
						<p role="alert" className="text-sm text-destructive">
							{problem}
						</p>
					)}
					{Object.keys(errors).length > 0 && (
						<p role="alert" className="sr-only">
							{Object.keys(errors).length === 1 ? 'A field needs attention' : `${Object.keys(errors).length} fields need attention`}
						</p>
					)}
					<div className="flex gap-2">
						<Button type="submit" disabled={saving}>
							{existing ? 'Save' : 'Create'}
						</Button>
						<Button type="button" variant="outline" onClick={requestClose}>
							{existing ? 'Close' : 'Cancel'}
						</Button>
					</div>
					{existing && (
						<dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
							<dt>ID</dt>
							<dd>{existing.id}</dd>
							<dt>Created</dt>
							<dd>
								{when(existing.createdAt)}
								{existing.createdBy ? ` by ${existing.createdBy.email}` : ''}
							</dd>
							<dt>Modified</dt>
							<dd>
								{when(existing.modifiedAt)}
								{existing.modifiedBy ? ` by ${existing.modifiedBy.email}` : ''}
							</dd>
						</dl>
					)}
				</form>
				{existing && (
					<section aria-labelledby="activity-heading" className="flex flex-col gap-3 border-t p-4">
						<h3 id="activity-heading" className="text-sm font-semibold">
							Comments and history
						</h3>
						<form className="flex flex-col gap-2" onSubmit={addComment}>
							<Textarea
								aria-label="Add a comment"
								placeholder="Add a comment"
								rows={2}
								value={comment}
								aria-invalid={commentError ? true : undefined}
								aria-describedby={commentError ? 'comment-error' : undefined}
								onChange={(event) => {
									setComment(event.target.value)
									setCommentError(null)
								}}
							/>
							{commentError && (
								<p id="comment-error" className="text-xs text-destructive">
									{commentError}
								</p>
							)}
							<Button type="submit" size="sm" className="self-start" disabled={posting}>
								Comment
							</Button>
						</form>
						<ol aria-label="Comments and history" className="flex flex-col gap-2.5 text-sm">
							{activity.map((item) => (
								<li key={`${item.kind}-${item.id}`} className="flex gap-2">
									{item.kind === 'comment' ? (
										<MessageSquare aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-sky-700 dark:text-sky-300" />
									) : (
										<History aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
									)}
									<div className="min-w-0">
										<p className="text-xs text-muted-foreground">
											<span className="font-medium text-foreground">{item.by ?? 'Someone'}</span> · <time dateTime={item.at}>{when(item.at)}</time>
										</p>
										{item.kind === 'comment' ? (
											<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{item.body}</p>
										) : item.changes.length ? (
											<ul className="text-muted-foreground">
												{item.changes.map((change) => (
													<li key={change.column} className="[overflow-wrap:anywhere]">
														{item.kind === 'created' ? 'Set' : item.kind === 'imported' ? 'Imported' : 'Changed'} {change.column}
														{change.from ? ` ${change.from} →` : ''} {change.to || '(empty)'}
													</li>
												))}
											</ul>
										) : (
											<p className="text-muted-foreground">{item.kind === 'imported' ? 'Imported' : item.kind === 'created' ? 'Created' : 'Changed'}</p>
										)}
									</div>
								</li>
							))}
						</ol>
					</section>
				)}
			</SheetContent>
			<AlertDialog open={askDiscard} onOpenChange={setAskDiscard}>
				<AlertDialogContent onCloseAutoFocus={discardReturn.onCloseAutoFocus}>
					<AlertDialogHeader>
						<AlertDialogTitle>Discard your changes?</AlertDialogTitle>
						<AlertDialogDescription>
							{existing ? 'What you changed in this record' : 'This new record'} hasn't been saved. Keep editing to save it, or discard it.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Keep editing</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								setAskDiscard(false)
								onClose()
							}}
						>
							Discard changes
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</Sheet>
	)
}
