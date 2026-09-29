import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
	api,
	failure,
	newRequestId,
	type Priority,
	type Project,
	priorities,
	sentence,
	type Todo,
	unreachable
} from './api'
import { errorIdFor, useFocusAfterRender } from './focus'
import { type ProjectView, ProjectsBar } from './ProjectsBar'
import { priorityLabels, type RenameResult, TodoItem } from './TodoItem'

const filters = {
	All: () => true,
	Open: (todo: Todo) => !todo.done,
	Done: (todo: Todo) => todo.done
}
type Filter = keyof typeof filters

const emptyMessages: Record<Filter, string> = {
	All: 'No todos yet',
	Open: 'No open todos',
	Done: 'No done todos'
}

const inView = (view: ProjectView) => (todo: Todo) =>
	view === 'all' ? true : view === 'none' ? todo.projectId === null : todo.projectId === view

// onSignedOut: the server says the session has ended (401), so show sign-in again.
export function TodoList({ onSignedOut }: { onSignedOut: () => void }) {
	const [todos, setTodos] = useState<Todo[]>([])
	const [projects, setProjects] = useState<Project[]>([])
	// The list is only known to be empty once it has loaded.
	const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading')
	const [newTitle, setNewTitle] = useState('')
	const [newPriority, setNewPriority] = useState<Priority>('normal')
	const [filter, setFilter] = useState<Filter>('All')
	const [view, setView] = useState<ProjectView>('all')
	// retryable: the same request may succeed later (no connection, server trouble), unlike a rejected title.
	const [addError, setAddError] = useState<{ message: string; retryable: boolean } | null>(null)
	// Failed one-click changes, by todo id.
	const [rowErrors, setRowErrors] = useState<Record<number, string>>({})
	// What is happening now ("Saving…", "Saved …"); anything newer replaces it.
	const [status, setStatus] = useState<string | null>(null)
	const newTitleField = useRef<HTMLInputElement>(null)
	const focusLater = useFocusAfterRender()
	// One add at a time: a second Enter before the reply must not add it again.
	// A ref, because two key presses can arrive before React re-renders.
	const adding = useRef(false)
	const [isAdding, setIsAdding] = useState(false)
	// Kept across retries of the same add, so a lost reply can't make a duplicate.
	const addRequestId = useRef<string | null>(null)

	useEffect(() => {
		Promise.all([api.todos.get(), api.projects.get()])
			.then(([todoResponse, projectResponse]) => {
				if (todoResponse.status === 401 || projectResponse.status === 401) return onSignedOut()
				if (!todoResponse.data || !projectResponse.data) return setLoadState('failed')
				setTodos(todoResponse.data)
				setProjects(projectResponse.data)
				setLoadState('ready')
			})
			.catch(() => setLoadState('failed'))
		// Loaded once; onSignedOut only matters if the session has ended.
	}, [])

	const replace = (id: number, next: (todo: Todo) => Todo) =>
		setTodos((current) => current.map((todo) => (todo.id === id ? next(todo) : todo)))
	const forget = (id: number) => setTodos((current) => current.filter((todo) => todo.id !== id))
	const setRowError = (id: number, message: string | null) =>
		setRowErrors(({ [id]: _, ...others }) => (message ? { ...others, [id]: message } : others))

	// A new action makes earlier feedback out of date.
	const startAction = (doing: string) => {
		setStatus(doing || null)
		setAddError(null)
		setRowErrors({})
	}

	// After a row disappears: the next row, else the previous one, else the new todo field.
	const focusAfterRemoving = (id: number) => {
		const index = visible.findIndex((todo) => todo.id === id)
		const neighbour = visible[index + 1] ?? visible[index - 1]
		focusLater(neighbour ? `[data-todo-id="${neighbour.id}"] input[type="checkbox"]` : '#new-todo-title')
	}

	const add = async (event?: FormEvent) => {
		event?.preventDefault()
		if (!newTitle.trim() || adding.current) return
		adding.current = true
		setIsAdding(true)
		startAction('Adding…')
		addRequestId.current ??= newRequestId()
		// What was sent: the field stays editable while it saves.
		const submitted = newTitle
		const submittedPriority = newPriority
		try {
			const result = await api.todos.post({
				title: submitted,
				priority: submittedPriority,
				projectId: typeof view === 'number' ? view : null,
				requestId: addRequestId.current
			})
			const { data, status } = result
			if (status === 401) return onSignedOut()
			if (data) {
				setTodos((current) => [data, ...current.filter((todo) => todo.id !== data.id)])
				// Clear only what was added: anything typed since is the next todo, and is kept.
				setNewTitle((current) => (current === submitted ? '' : current))
				setNewPriority((current) => (current === submittedPriority ? 'normal' : current))
				setStatus(`Added “${data.title}”`)
				addRequestId.current = null
				// Ready for the next one, even if Add was clicked.
				newTitleField.current?.focus()
			} else {
				setStatus(null)
				setAddError(failure(result, "Couldn't add the todo"))
			}
		} catch {
			setStatus(null)
			setAddError({ message: unreachable, retryable: true })
		} finally {
			adding.current = false
			setIsAdding(false)
		}
	}

	const rename = async (id: number, title: string, version: number): Promise<RenameResult> => {
		startAction('Saving…')
		const outcome = await saveTitle(id, title, version)
		setStatus(outcome.kind === 'saved' ? `Saved “${title.trim()}”` : null)
		return outcome
	}

	const saveTitle = async (id: number, title: string, version: number): Promise<RenameResult> => {
		try {
			const result = await api.todos({ id }).patch({ title, version })
			const { data, error, status } = result
			if (status === 401) {
				onSignedOut()
				return { kind: 'failed', message: 'you were signed out', retryable: false }
			}
			if (data) {
				replace(id, () => data)
				return { kind: 'saved' }
			}
			if (status === 409) {
				const { current } = error?.value as { current: Todo }
				replace(id, () => current)
				return { kind: 'conflict', current }
			}
			if (status === 404) return { kind: 'gone' }
			const { message, retryable } = failure(result, "the server couldn't save it")
			return { kind: 'failed', message: result.response ? message : message.toLowerCase(), retryable }
		} catch {
			return { kind: 'failed', message: unreachable.toLowerCase(), retryable: true }
		}
	}

	// Done, priority and project show at once; if saving fails they go back and the row says so.
	const change = async (id: number, changes: Partial<Pick<Todo, 'done' | 'priority' | 'projectId'>>) => {
		const before = todos.find((todo) => todo.id === id)
		if (!before) return
		replace(id, (todo) => ({ ...todo, ...changes }))
		startAction('Saving…')
		const undo = (message: string) => {
			setStatus(null)
			replace(id, (todo) => ({ ...todo, ...Object.fromEntries(Object.keys(changes).map((key) => [key, before[key as keyof typeof changes]])) }))
			setRowError(id, `Not saved: ${sentence(message)}`)
		}
		try {
			const result = await api.todos({ id }).patch(changes)
			const { data, status } = result
			if (status === 401) return onSignedOut()
			if (data) {
				replace(id, () => data)
				return setStatus(`Saved “${data.title}”`)
			}
			if (status === 404) {
				setStatus(null)
				focusAfterRemoving(id)
				return forget(id)
			}
			undo(failure(result, "the server couldn't save it").message)
		} catch {
			undo(unreachable.toLowerCase())
		}
	}

	const remove = async (id: number) => {
		const title = todos.find((todo) => todo.id === id)?.title
		startAction('Deleting…')
		const failed = (message: string) => {
			setStatus(null)
			setRowError(id, `Not deleted: ${sentence(message)}`)
		}
		try {
			const result = await api.todos({ id }).delete()
			if (result.status === 401) return onSignedOut()
			// 404: someone else deleted it already, which is what I wanted.
			if (result.status === 204 || result.status === 404) {
				setStatus(`Deleted “${title}”`)
				focusAfterRemoving(id)
				return forget(id)
			}
			failed(failure(result, "the server couldn't delete it").message)
		} catch {
			failed(unreachable.toLowerCase())
		}
	}

	const scoped = todos.filter(inView(view))
	const visible = scoped.filter(filters[filter])
	const toFix = todos.filter((todo) => todo.titleProblem)

	return (
		<>
			<h1>Todos</h1>
			{loadState === 'ready' && (
				<p className="status" role="status">
					{status}
				</p>
			)}
			<form className="new-todo" onSubmit={add}>
				<input
					id="new-todo-title"
					ref={newTitleField}
					aria-label="New todo title"
					aria-invalid={addError ? true : undefined}
					aria-describedby={addError ? errorIdFor('new-todo-title') : undefined}
					autoFocus
					placeholder="What needs doing?"
					value={newTitle}
					onChange={(event) => {
						setNewTitle(event.target.value)
						setAddError(null)
						addRequestId.current = null
					}}
				/>
				<select
					aria-label="New todo priority"
					value={newPriority}
					onChange={(event) => setNewPriority(event.target.value as Priority)}
				>
					{priorities.map((priority) => (
						<option key={priority} value={priority}>
							{priorityLabels[priority]}
						</option>
					))}
				</select>
				<button type="submit" disabled={!newTitle.trim() || isAdding}>
					Add
				</button>
			</form>
			{addError && (
				<div className="error" role="alert" id={errorIdFor('new-todo-title')}>
					<span>Not added: {sentence(addError.message)} Your text is still here.</span>
					{addError.retryable && (
						<>
							{' '}
							<button type="button" onClick={() => add()} disabled={isAdding}>
								Retry
							</button>
						</>
					)}
				</div>
			)}

			{loadState === 'ready' && (
				<ProjectsBar
					projects={projects}
					view={view}
					onView={setView}
					onChanged={setProjects}
					onSignedOut={onSignedOut}
					onActivity={() => startAction('')}
				/>
			)}

			<nav className="filters" aria-label="Filter todos">
				{(Object.keys(filters) as Filter[]).map((name) => (
					<button key={name} type="button" aria-pressed={filter === name} onClick={() => setFilter(name)}>
						{name} <span className="count">{scoped.filter(filters[name]).length}</span>
					</button>
				))}
			</nav>

			{toFix.length > 0 && (
				<section className="to-fix" aria-labelledby="to-fix-heading">
					<h2 id="to-fix-heading">Titles to fix</h2>
					<p>These titles were saved before today's title rules. Rename them to fix them; nothing was changed.</p>
					<ul aria-label="Titles to fix">
						{toFix.map((todo) => (
							<li key={todo.id}>
								<span className="title">{todo.title}</span> <span className="problem">{todo.titleProblem}</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{loadState === 'loading' ? (
				<p className="empty" role="status">
					Loading todos…
				</p>
			) : loadState === 'failed' ? (
				<p className="error" role="alert">
					Couldn't load the todos. Reload the page to try again.
				</p>
			) : visible.length ? (
				<ul className="todos" aria-label="Todos">
					{visible.map((todo) => (
						<TodoItem
							key={todo.id}
							todo={todo}
							projects={projects}
							rowError={rowErrors[todo.id] ?? null}
							onRename={(title, version) => rename(todo.id, title, version)}
							onToggle={(done) => change(todo.id, { done })}
							onPrioritise={(priority) => change(todo.id, { priority })}
							onMove={(projectId) => change(todo.id, { projectId })}
							onDelete={() => remove(todo.id)}
							onGone={() => {
								focusAfterRemoving(todo.id)
								forget(todo.id)
							}}
						/>
					))}
				</ul>
			) : (
				<p className="empty">{emptyMessages[filter]}</p>
			)}
		</>
	)
}
