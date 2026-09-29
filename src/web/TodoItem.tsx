import { type FormEvent, useEffect, useRef, useState } from 'react'
import { type Priority, type Project, priorities, sentence, type Todo } from './api'

export const priorityLabels: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High' }

// What happened to a rename, as the list reports it back.
export type RenameResult =
	| { kind: 'saved' }
	| { kind: 'conflict'; current: Todo }
	| { kind: 'gone' }
	| { kind: 'failed'; message: string; retryable: boolean }

type Props = {
	todo: Todo
	projects: Project[]
	// A failed one-click change (done, priority, project), shown on the row.
	rowError: string | null
	onRename: (title: string, version: number) => Promise<RenameResult>
	onToggle: (done: boolean) => void
	onPrioritise: (priority: Priority) => void
	onMove: (projectId: number | null) => void
	onDelete: () => void
	// The todo turned out to be deleted by someone else; drop it from the list.
	onGone: () => void
}

type EditState =
	| { kind: 'editing' }
	| { kind: 'conflict'; current: Todo }
	| { kind: 'gone' }
	| { kind: 'failed'; message: string; retryable: boolean }

export function TodoItem({ todo, projects, rowError, onRename, onToggle, onPrioritise, onMove, onDelete, onGone }: Props) {
	const [draft, setDraft] = useState<string | null>(null)
	const [state, setState] = useState<EditState>({ kind: 'editing' })
	// The version the rename started from; after a conflict, the one I chose to overwrite.
	const baseVersion = useRef(todo.version)
	const saving = useRef(false)
	// When the editor closes, focus goes back to this todo's Rename button.
	const renameButton = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(false)

	useEffect(() => {
		if (draft === null && returnFocus.current) {
			returnFocus.current = false
			renameButton.current?.focus()
		}
	}, [draft])

	const titleId = `todo-${todo.id}-title`
	const editorErrorId = `todo-${todo.id}-editor-error`
	const rowErrorId = `todo-${todo.id}-error`
	// Row controls keep their fixed names; the title says which todo they are for.
	const describedBy = rowError ? `${titleId} ${rowErrorId}` : titleId

	const open = () => {
		baseVersion.current = todo.version
		setState({ kind: 'editing' })
		setDraft(todo.title)
	}
	const close = () => {
		if (state.kind === 'gone') return onGone()
		returnFocus.current = true
		setDraft(null)
		setState({ kind: 'editing' })
	}

	const save = async (version = baseVersion.current) => {
		if (!draft?.trim() || saving.current) return
		saving.current = true
		try {
			const result = await onRename(draft, version)
			if (result.kind === 'saved') return close()
			if (result.kind === 'conflict') baseVersion.current = result.current.version
			setState(result)
		} finally {
			saving.current = false
		}
	}

	const submit = (event: FormEvent) => {
		event.preventDefault()
		if (state.kind === 'gone') return
		void save()
	}

	if (draft !== null) {
		const hasError = state.kind !== 'editing'
		return (
			<li className="todo editing" data-todo-id={todo.id}>
				<form onSubmit={submit}>
					<input
						aria-label="Todo title"
						aria-invalid={hasError || undefined}
						aria-describedby={hasError ? editorErrorId : undefined}
						value={draft}
						autoFocus
						onChange={(event) => {
							setDraft(event.target.value)
							// A rejected title is fixed by editing it: back to a plain Save.
							if (state.kind === 'failed' && !state.retryable) setState({ kind: 'editing' })
						}}
						onKeyDown={(event) => event.key === 'Escape' && close()}
					/>
					<span className="buttons">
						{state.kind === 'editing' && (
							<button type="submit" disabled={!draft.trim()}>
								Save
							</button>
						)}
						{state.kind === 'failed' && (
							<button type="submit" disabled={!draft.trim()}>
								{state.retryable ? 'Retry' : 'Save'}
							</button>
						)}
						{state.kind === 'conflict' && (
							<button type="submit" disabled={!draft.trim()}>
								Save mine anyway
							</button>
						)}
						<button type="button" onClick={close}>
							Cancel
						</button>
					</span>
				</form>
				{state.kind === 'failed' && (
					<p className="error" role="alert" id={editorErrorId}>
						Not saved: {sentence(state.message)} Your text is still here{state.retryable ? '' : ' to fix'}.
					</p>
				)}
				{state.kind === 'conflict' && (
					<p className="error" role="alert" id={editorErrorId}>
						Not saved: {state.current.updatedBy?.email ?? 'someone else'} changed it first, to:{' '}
						<q className="theirs">{state.current.title}</q>
					</p>
				)}
				{state.kind === 'gone' && (
					<p className="error" role="alert" id={editorErrorId}>
						This todo no longer exists: someone deleted it. Your text is kept here.
					</p>
				)}
			</li>
		)
	}

	return (
		<li className={`todo priority-${todo.priority}${todo.done ? ' done' : ''}`} data-todo-id={todo.id}>
			<div className="main">
				<input
					type="checkbox"
					aria-label="Done"
					aria-describedby={describedBy}
					checked={todo.done}
					onChange={(event) => onToggle(event.target.checked)}
				/>
				<div className="text">
					<span className="title" id={titleId} onDoubleClick={open}>
						{todo.title}
					</span>
					{todo.titleProblem && <span className="problem">{todo.titleProblem}</span>}
					{(todo.createdBy || todo.updatedBy) && (
						<span className="who">
							{todo.createdBy && <span>Created by {todo.createdBy.email}</span>}
							{todo.updatedBy && <span>Last changed by {todo.updatedBy.email}</span>}
						</span>
					)}
					{rowError && (
						<span className="error" role="alert" id={rowErrorId}>
							{rowError}
						</span>
					)}
				</div>
			</div>
			<div className="actions">
				<select
					aria-label="Priority"
					aria-describedby={describedBy}
					value={todo.priority}
					onChange={(event) => onPrioritise(event.target.value as Priority)}
				>
					{priorities.map((priority) => (
						<option key={priority} value={priority}>
							{priorityLabels[priority]}
						</option>
					))}
				</select>
				<select
					aria-label="Project"
					aria-describedby={describedBy}
					value={todo.projectId ?? ''}
					onChange={(event) => onMove(event.target.value ? Number(event.target.value) : null)}
				>
					<option value="">No project</option>
					{projects.map((project) => (
						<option key={project.id} value={project.id}>
							{project.name}
						</option>
					))}
				</select>
				<button type="button" ref={renameButton} aria-describedby={describedBy} onClick={open}>
					Rename
				</button>
				<button type="button" aria-describedby={describedBy} onClick={onDelete}>
					Delete
				</button>
			</div>
		</li>
	)
}
