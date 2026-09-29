import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api, type Todo } from './api'
import { TodoItem } from './TodoItem'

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

// The server's {error} message, or a fallback when there is none (e.g. no connection).
const errorMessage = (body: unknown) =>
	typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
		? body.error
		: "Couldn't add the todo"

export function App() {
	const [todos, setTodos] = useState<Todo[]>([])
	// The list is only known to be empty once it has loaded.
	const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading')
	const [newTitle, setNewTitle] = useState('')
	const [filter, setFilter] = useState<Filter>('All')
	const [addError, setAddError] = useState<string | null>(null)
	// One add at a time: a second Enter before the reply must not add it again.
	// A ref, because two key presses can arrive before React re-renders.
	const adding = useRef(false)
	const [isAdding, setIsAdding] = useState(false)

	useEffect(() => {
		api.todos
			.get()
			.then(({ data }) => {
				if (!data) return setLoadState('failed')
				setTodos(data)
				setLoadState('ready')
			})
			.catch(() => setLoadState('failed'))
	}, [])

	const add = async (event: FormEvent) => {
		event.preventDefault()
		if (!newTitle.trim() || adding.current) return
		adding.current = true
		setIsAdding(true)
		try {
			const { data, error } = await api.todos.post({ title: newTitle })
			if (data) {
				setTodos((current) => [data, ...current])
				setNewTitle('')
				setAddError(null)
			} else {
				setAddError(errorMessage(error?.value))
			}
		} finally {
			adding.current = false
			setIsAdding(false)
		}
	}

	const replace = (id: number, next: (todo: Todo) => Todo) =>
		setTodos((current) => current.map((todo) => (todo.id === id ? next(todo) : todo)))

	const rename = async (id: number, title: string) => {
		const { data } = await api.todos({ id }).patch({ title })
		if (data) replace(id, () => data)
		return Boolean(data)
	}

	// The checkbox follows the click at once; if saving fails it goes back.
	const toggle = async (id: number, done: boolean) => {
		replace(id, (todo) => ({ ...todo, done }))
		const { data } = await api.todos({ id }).patch({ done })
		replace(id, (todo) => data ?? { ...todo, done: !done })
	}

	const remove = async (id: number) => {
		const { status } = await api.todos({ id }).delete()
		if (status === 204) setTodos((current) => current.filter((todo) => todo.id !== id))
	}

	const visible = todos.filter(filters[filter])

	return (
		<main>
			<h1>Todos</h1>
			<form className="new-todo" onSubmit={add}>
				<input
					aria-label="New todo title"
					placeholder="What needs doing?"
					value={newTitle}
					onChange={(event) => {
						setNewTitle(event.target.value)
						setAddError(null)
					}}
				/>
				<button type="submit" disabled={!newTitle.trim() || isAdding}>
					Add
				</button>
			</form>
			{addError && (
				<p className="error" role="alert">
					{addError}
				</p>
			)}

			<nav className="filters" aria-label="Filter todos">
				{(Object.keys(filters) as Filter[]).map((name) => (
					<button
						key={name}
						type="button"
						aria-pressed={filter === name}
						onClick={() => setFilter(name)}
					>
						{name} <span className="count">{todos.filter(filters[name]).length}</span>
					</button>
				))}
			</nav>

			{loadState === 'loading' ? (
				<p className="empty" role="status">
					Loading todos…
				</p>
			) : loadState === 'failed' ? (
				<p className="error" role="alert">
					Couldn't load the todos. Reload the page to try again.
				</p>
			) : visible.length ? (
				<ul className="todos">
					{visible.map((todo) => (
						<TodoItem
							key={todo.id}
							todo={todo}
							onRename={(title) => rename(todo.id, title)}
							onToggle={(done) => toggle(todo.id, done)}
							onDelete={() => remove(todo.id)}
						/>
					))}
				</ul>
			) : (
				<p className="empty">{emptyMessages[filter]}</p>
			)}
		</main>
	)
}
