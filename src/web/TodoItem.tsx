import { type FormEvent, useState } from 'react'
import type { Todo } from './api'

type Props = {
	todo: Todo
	onRename: (title: string) => Promise<boolean>
	onToggle: (done: boolean) => void
	onDelete: () => void
}

export function TodoItem({ todo, onRename, onToggle, onDelete }: Props) {
	const [draft, setDraft] = useState<string | null>(null)

	const save = async (event: FormEvent) => {
		event.preventDefault()
		if (!draft?.trim()) return
		if (await onRename(draft)) setDraft(null)
	}

	if (draft !== null) {
		return (
			<li className="todo editing">
				<form onSubmit={save}>
					<input
						aria-label="Todo title"
						value={draft}
						autoFocus
						onChange={(event) => setDraft(event.target.value)}
						onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
					/>
					<button type="submit" disabled={!draft.trim()}>
						Save
					</button>
					<button type="button" onClick={() => setDraft(null)}>
						Cancel
					</button>
				</form>
			</li>
		)
	}

	return (
		<li className={todo.done ? 'todo done' : 'todo'}>
			<label className="check">
				<input
					type="checkbox"
					aria-label="Done"
					checked={todo.done}
					onChange={(event) => onToggle(event.target.checked)}
				/>
			</label>
			<div className="text">
				<span className="title" onDoubleClick={() => setDraft(todo.title)}>
					{todo.title}
				</span>
				{(todo.createdBy || todo.updatedBy) && (
					<span className="who">
						{todo.createdBy && <span>Created by {todo.createdBy.email}</span>}
						{todo.updatedBy && <span>Last changed by {todo.updatedBy.email}</span>}
					</span>
				)}
			</div>
			<button type="button" onClick={() => setDraft(todo.title)}>
				Rename
			</button>
			<button type="button" onClick={onDelete}>
				Delete
			</button>
		</li>
	)
}
