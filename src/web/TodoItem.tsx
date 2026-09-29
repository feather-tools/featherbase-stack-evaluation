import { type FormEvent, useState } from 'react'
import { type Priority, priorities, type Todo } from './api'

export const priorityLabels: Record<Priority, string> = { low: 'Low', normal: 'Normal', high: 'High' }

type Props = {
	todo: Todo
	onRename: (title: string) => Promise<boolean>
	onToggle: (done: boolean) => void
	onPrioritise: (priority: Priority) => void
	onDelete: () => void
}

export function TodoItem({ todo, onRename, onToggle, onPrioritise, onDelete }: Props) {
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
		<li className={`todo priority-${todo.priority}${todo.done ? ' done' : ''}`}>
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
			<select
				aria-label="Priority"
				value={todo.priority}
				onChange={(event) => onPrioritise(event.target.value as Priority)}
			>
				{priorities.map((priority) => (
					<option key={priority} value={priority}>
						{priorityLabels[priority]}
					</option>
				))}
			</select>
			<button type="button" onClick={() => setDraft(todo.title)}>
				Rename
			</button>
			<button type="button" onClick={onDelete}>
				Delete
			</button>
		</li>
	)
}
