import { ChevronDown, Folder, User } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'
import { MY_TASKS, newRequestId, type Priority, type Project, priorities, priorityLabels, sentence, type Todo } from './api'
import { errorIdFor, useFocusAfterRender } from './focus'
import { type RenameResult, TaskRow } from './TaskRow'
import { pathOf, type View } from './view'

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

export type AddResult = { kind: 'added' } | { kind: 'signed-out' } | { kind: 'failed'; message: string; retryable: boolean }

type Props = {
	view: View
	heading: ReactNode
	statusLine: ReactNode
	// The todos in this view, and every todo (for "Titles to fix").
	todos: Todo[]
	allTodos: Todo[]
	projects: Project[]
	rowErrors: Record<number, string>
	activity: number
	onAdd: (title: string, priority: Priority, requestId: string) => Promise<AddResult>
	onRename: (id: number, title: string, version: number) => Promise<RenameResult>
	onToggle: (id: number, done: boolean) => void
	onPrioritise: (id: number, priority: Priority) => void
	onMove: (id: number, projectId: number | null) => void
	onMoveMany: (ids: number[], projectId: number | null) => Promise<boolean>
	onDelete: (id: number) => void
	onGone: (id: number) => void
}

// My tasks, All tasks or one project: filters, the add form, moving several, and the list.
export function TaskView(props: Props) {
	const { view, heading, statusLine, todos, allTodos, projects, rowErrors, activity } = props
	const [filter, setFilter] = useState<Filter>('All')
	const [selected, setSelected] = useState<Set<number>>(new Set())
	const [newTitle, setNewTitle] = useState('')
	const [newPriority, setNewPriority] = useState<Priority>('normal')
	// retryable: the same request may succeed later (no connection, server trouble), unlike a rejected title.
	const [addError, setAddError] = useState<{ message: string; retryable: boolean } | null>(null)
	const newTitleField = useRef<HTMLInputElement>(null)
	// One add at a time: a second Enter before the reply must not add it again.
	// A ref, because two key presses can arrive before React re-renders.
	const adding = useRef(false)
	const [isAdding, setIsAdding] = useState(false)
	// Kept across retries of the same add, so a lost reply can't make a duplicate.
	const addRequestId = useRef<string | null>(null)
	const focusLater = useFocusAfterRender()
	// Move selected to was chosen: the list places focus, not the menu.
	const handingOffFocus = useRef(false)

	// A new view starts on All with nothing selected.
	useEffect(() => {
		setFilter('All')
		setSelected(new Set())
	}, [pathOf(view)])
	// Another action started: an earlier add error is out of date.
	useEffect(() => setAddError(null), [activity])

	const add = async (event?: FormEvent) => {
		event?.preventDefault()
		if (!newTitle.trim() || adding.current) return
		adding.current = true
		setIsAdding(true)
		addRequestId.current ??= newRequestId()
		// What was sent: the field stays editable while it saves.
		const submitted = newTitle
		const submittedPriority = newPriority
		try {
			const result = await props.onAdd(submitted, submittedPriority, addRequestId.current)
			if (result.kind === 'added') {
				// Clear only what was added: anything typed since is the next todo, and is kept.
				setNewTitle((current) => (current === submitted ? '' : current))
				setNewPriority((current) => (current === submittedPriority ? 'normal' : current))
				addRequestId.current = null
				// Ready for the next one, even if Add was clicked.
				newTitleField.current?.focus()
			} else if (result.kind === 'failed') {
				setAddError({ message: result.message, retryable: result.retryable })
			}
		} finally {
			adding.current = false
			setIsAdding(false)
		}
	}

	const visible = todos.filter(filters[filter])
	const chosen = visible.filter(({ id }) => selected.has(id)).map(({ id }) => id)
	const toFix = allTodos.filter((todo) => todo.titleProblem)
	const select = (id: number, on: boolean) =>
		setSelected((current) => {
			const next = new Set(current)
			if (on) next.add(id)
			else next.delete(id)
			return next
		})
	// The bar and its button go away with the selection: focus goes to the
	// first task still in this view, else the new todo field.
	const moveChosen = async (projectId: number | null) => {
		if (await props.onMoveMany(chosen, projectId)) {
			setSelected(new Set())
			focusLater(['[data-todo-id] [aria-label="Done"]', '#new-todo-title'])
		}
	}
	const destinations = [{ id: null, name: MY_TASKS }, ...projects.map(({ id, name }) => ({ id, name }))]

	return (
		<section aria-labelledby="view-heading" className="flex flex-col gap-3">
			{/* The view's title with its filters, then what is happening now. */}
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
				<div className="min-w-0">{heading}</div>
				<nav className="flex flex-wrap gap-1.5" aria-label="Filter todos">
					{(Object.keys(filters) as Filter[]).map((name) => (
						<button
							key={name}
							type="button"
							aria-pressed={filter === name}
							onClick={() => setFilter(name)}
							className={cn(
								'rounded-full border bg-background px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
								filter === name && 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
							)}
						>
							{name} <span className="count">{todos.filter(filters[name]).length}</span>
						</button>
					))}
				</nav>
			</div>
			{statusLine}

			<form className="flex flex-wrap gap-2" onSubmit={add}>
				<Input
					id="new-todo-title"
					ref={newTitleField}
					className="min-w-0 flex-[1_1_12rem]"
					aria-label="New todo title"
					aria-invalid={addError ? true : undefined}
					aria-describedby={addError ? errorIdFor('new-todo-title') : undefined}
					autoFocus
					placeholder="Add a task"
					value={newTitle}
					onChange={(event) => {
						setNewTitle(event.target.value)
						setAddError(null)
						addRequestId.current = null
					}}
				/>
				<NativeSelect
					aria-label="New todo priority"
					value={newPriority}
					onChange={(event) => setNewPriority(event.target.value as Priority)}
				>
					{priorities.map((priority) => (
						<NativeSelectOption key={priority} value={priority}>
							{priorityLabels[priority]}
						</NativeSelectOption>
					))}
				</NativeSelect>
				<Button type="submit" disabled={!newTitle.trim() || isAdding}>
					Add
				</Button>
			</form>
			{addError && (
				<div className="text-sm text-destructive" role="alert" id={errorIdFor('new-todo-title')}>
					<span>Not added: {sentence(addError.message)} Your text is still here.</span>
					{addError.retryable && (
						<>
							{' '}
							<Button type="button" variant="outline" size="sm" onClick={() => add()} disabled={isAdding}>
								Retry
							</Button>
						</>
					)}
				</div>
			)}

			{chosen.length > 0 && (
				<div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900">
					<span>{chosen.length} selected</span>
					<span className="ml-auto flex gap-2">
						<DropdownMenu>
							<DropdownMenuTrigger asChild>
								<Button type="button" variant="outline" size="sm">
									Move selected to <ChevronDown aria-hidden="true" />
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent
								align="end"
								className="max-w-72"
								onCloseAutoFocus={(event) => {
									if (handingOffFocus.current) {
										handingOffFocus.current = false
										event.preventDefault()
									}
								}}
							>
								{destinations.map(({ id, name }) => (
									<DropdownMenuItem
										key={id ?? 'mine'}
										onSelect={() => {
											handingOffFocus.current = true
											void moveChosen(id)
										}}
									>
										{id === null ? <User aria-hidden="true" /> : <Folder aria-hidden="true" />}
										<span className="[overflow-wrap:anywhere]">{name}</span>
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => {
								setSelected(new Set())
								focusLater(['[data-todo-id] [aria-label="Done"]', '#new-todo-title'])
							}}
						>
							Clear
						</Button>
					</span>
				</div>
			)}

			{toFix.length > 0 && (
				<section className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" aria-labelledby="to-fix-heading">
					<h3 id="to-fix-heading" className="font-semibold">
						Titles to fix
					</h3>
					<p className="text-muted-foreground">
						These titles were saved before today's title rules. Rename them to fix them; nothing was changed.
					</p>
					<ul aria-label="Titles to fix" className="mt-1 flex flex-col gap-1">
						{toFix.map((todo) => (
							<li key={todo.id} className="[overflow-wrap:anywhere]">
								<span className="title">{todo.title}</span> <span className="text-amber-800">{todo.titleProblem}</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{visible.length ? (
				<ul className="overflow-hidden rounded-lg border" aria-label="Todos">
					{visible.map((todo) => (
						<TaskRow
							key={todo.id}
							todo={todo}
							projects={projects}
							showWhere={view.kind === 'all'}
							selecting={chosen.length > 0}
							selected={selected.has(todo.id)}
							onSelect={(on) => select(todo.id, on)}
							rowError={rowErrors[todo.id] ?? null}
							onRename={(title, version) => props.onRename(todo.id, title, version)}
							onToggle={(done) => props.onToggle(todo.id, done)}
							onPrioritise={(priority) => props.onPrioritise(todo.id, priority)}
							onMove={(projectId) => props.onMove(todo.id, projectId)}
							onDelete={() => props.onDelete(todo.id)}
							onGone={() => props.onGone(todo.id)}
						/>
					))}
				</ul>
			) : (
				<p className="rounded-lg border px-3 py-2.5 text-sm text-muted-foreground">{emptyMessages[filter]}</p>
			)}
		</section>
	)
}
