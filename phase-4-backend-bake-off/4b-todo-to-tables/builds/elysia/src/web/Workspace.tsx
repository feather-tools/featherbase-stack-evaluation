import { useEffect, useMemo, useRef, useState } from 'react'
import {
	api,
	failure,
	MY_TASKS,
	newRequestId,
	type Priority,
	type Project,
	sentence,
	type Todo,
	unreachable,
	type User
} from './api'
import { useFocusAfterRender } from './focus'
import { type Outcome, ProjectHeader, ProjectsPage } from './Projects'
import { AppName, Sidebar, StarredTabs, TopBar } from './Shell'
import type { RenameResult } from './TaskRow'
import { type AddResult, TaskView } from './TaskView'
import { ColumnsPage } from './tables/ColumnsPage'
import { api as tablesApi, type DataTable } from './tables/client'
import { Designer } from './tables/Designer'
import { ImportPage } from './tables/ImportPage'
import { TablePage } from './tables/TablePage'
import { useView, type View } from './view'

const byName = (projects: Project[]) =>
	[...projects].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id)

// Signed in: the shell, the current view, and every save. The whole list is
// loaded once; views, counts and filters are worked out from it.
export function Workspace({ user, onSignOut, onSignedOut }: { user: User; onSignOut: () => void; onSignedOut: () => void }) {
	const [view, go] = useView()
	const [todos, setTodos] = useState<Todo[]>([])
	const [projects, setProjects] = useState<Project[]>([])
	const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading')
	// What is happening now ("Saving…", "Saved …"); anything newer replaces it.
	const [status, setStatus] = useState<string | null>(null)
	// Failed one-click changes, by todo id.
	const [rowErrors, setRowErrors] = useState<Record<number, string>>({})
	// A failed star, which has no field of its own.
	const [problem, setProblem] = useState<string | null>(null)
	// Goes up whenever an action starts, so earlier feedback anywhere clears.
	const [activity, setActivity] = useState(0)
	const focusLater = useFocusAfterRender()
	// Tables people made (change 07); undefined until loaded.
	const [tables, setTables] = useState<DataTable[] | undefined>(undefined)
	const refreshTables = async () => {
		const result = await tablesApi.tables.get()
		if (result.data) {
			setTables(result.data)
			return result.data
		}
		if (result.status === 401) onSignedOut()
		return undefined
	}
	useEffect(() => {
		void refreshTables()
	}, [])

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
	const forget = (ids: number[]) => setTodos((current) => current.filter((todo) => !ids.includes(todo.id)))
	const setRowError = (id: number, message: string | null) =>
		setRowErrors(({ [id]: _, ...others }) => (message ? { ...others, [id]: message } : others))

	// A new action makes earlier feedback out of date.
	const startAction = (doing: string | null) => {
		setStatus(doing)
		setRowErrors({})
		setProblem(null)
		setActivity((count) => count + 1)
	}

	const projectName = (projectId: number | null) =>
		projectId === null ? MY_TASKS : (projects.find(({ id }) => id === projectId)?.name ?? 'that project')

	// ── Todos ────────────────────────────────────────────────────────────────

	const add = async (title: string, priority: Priority, requestId: string): Promise<AddResult> => {
		startAction('Adding…')
		try {
			const result = await api.todos.post({
				title,
				priority,
				projectId: view.kind === 'project' ? view.id : null,
				requestId
			})
			if (result.status === 401) {
				onSignedOut()
				return { kind: 'signed-out' }
			}
			if (result.data) {
				const added = result.data
				setTodos((current) => [added, ...current.filter((todo) => todo.id !== added.id)])
				setStatus(`Added “${added.title}”`)
				return { kind: 'added' }
			}
			setStatus(null)
			return { kind: 'failed', ...failure(result, "Couldn't add the todo") }
		} catch {
			setStatus(null)
			return { kind: 'failed', message: unreachable, retryable: true }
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

	// After a row disappears: the next row, else the previous one, else the new todo field.
	const focusAfterRemoving = (id: number) => {
		const rows = [...document.querySelectorAll<HTMLElement>('[data-todo-id]')].map((row) => Number(row.dataset.todoId))
		const index = rows.indexOf(id)
		const neighbour = rows[index + 1] ?? rows[index - 1]
		focusLater([...(neighbour ? [`[data-todo-id="${neighbour}"] [aria-label="Done"]`] : []), '#new-todo-title', '#view-heading'])
	}

	// Done, priority and project show at once; if saving fails they go back and the row says so.
	const change = async (id: number, changes: Partial<Pick<Todo, 'done' | 'priority' | 'projectId'>>, saved?: (todo: Todo) => string) => {
		const before = todos.find((todo) => todo.id === id)
		if (!before) return
		replace(id, (todo) => ({ ...todo, ...changes }))
		startAction('Saving…')
		const undo = (message: string) => {
			setStatus(null)
			replace(id, (todo) => ({
				...todo,
				...Object.fromEntries(Object.keys(changes).map((key) => [key, before[key as keyof typeof changes]]))
			}))
			setRowError(id, `Not saved: ${sentence(message)}`)
		}
		try {
			const result = await api.todos({ id }).patch(changes)
			const { data, status } = result
			if (status === 401) return onSignedOut()
			if (data) {
				replace(id, () => data)
				return setStatus(saved ? saved(data) : `Saved “${data.title}”`)
			}
			if (status === 404) {
				setStatus(null)
				focusAfterRemoving(id)
				return forget([id])
			}
			undo(failure(result, "the server couldn't save it").message)
		} catch {
			undo(unreachable.toLowerCase())
		}
	}

	// Moving it out of the current view is like deleting it from here: focus goes
	// to the next task. Otherwise back to its Task actions button.
	const move = (id: number, projectId: number | null) => {
		const leaves = (view.kind === 'mine' && projectId !== null) || (view.kind === 'project' && projectId !== view.id)
		if (leaves) focusAfterRemoving(id)
		else focusLater(`[data-todo-id="${id}"] [aria-label="Task actions"]`)
		return change(id, { projectId }, (todo) => `Moved “${todo.title}” to ${projectName(projectId)}`)
	}

	// Several at once, in one request: all move or none do.
	const moveMany = async (ids: number[], projectId: number | null): Promise<boolean> => {
		startAction('Moving…')
		try {
			const result = await api.todos.move.post({ ids, projectId })
			if (result.status === 401) {
				onSignedOut()
				return false
			}
			if (result.data) {
				const moved = new Map(result.data.map((todo) => [todo.id, todo]))
				setTodos((current) => current.map((todo) => moved.get(todo.id) ?? todo))
				setStatus(`Moved ${ids.length === 1 ? `“${result.data[0].title}”` : `${ids.length} tasks`} to ${projectName(projectId)}`)
				return true
			}
			setStatus(null)
			setProblem(`Not moved: ${sentence(failure(result, "the server couldn't move them").message)}`)
		} catch {
			setStatus(null)
			setProblem(`Not moved: ${sentence(unreachable.toLowerCase())}`)
		}
		return false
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
				return forget([id])
			}
			failed(failure(result, "the server couldn't delete it").message)
		} catch {
			failed(unreachable.toLowerCase())
		}
	}

	// ── Projects ─────────────────────────────────────────────────────────────

	const createRequestId = useRef<{ name: string; id: string } | null>(null)
	const createProject = async (name: string): Promise<Outcome> => {
		startAction(null)
		// The same request id for a retry of the same name, so it's created once.
		if (createRequestId.current?.name !== name) createRequestId.current = { name, id: newRequestId() }
		try {
			const result = await api.projects.post({ name, requestId: createRequestId.current.id })
			if (result.status === 401) {
				onSignedOut()
				return null
			}
			if (result.data) {
				const created = result.data
				setProjects((current) => byName([...current.filter(({ id }) => id !== created.id), created]))
				setStatus(`Created “${created.name}”`)
				createRequestId.current = null
				return null
			}
			return failure(result, "Couldn't create the project").message
		} catch {
			return unreachable
		}
	}

	const renameProject = async (project: Project, name: string): Promise<Outcome> => {
		startAction(null)
		try {
			const result = await api.projects({ id: project.id }).patch({ name })
			if (result.status === 401) {
				onSignedOut()
				return null
			}
			if (result.data) {
				const renamed = result.data
				setProjects((current) => byName(current.map((each) => (each.id === renamed.id ? renamed : each))))
				setStatus(`Saved “${renamed.name}”`)
				return null
			}
			return failure(result, "Couldn't rename the project").message
		} catch {
			return unreachable
		}
	}

	const deleteProject = async (project: Project): Promise<Outcome> => {
		startAction(null)
		try {
			const result = await api.projects({ id: project.id }).delete()
			if (result.status === 401) {
				onSignedOut()
				return null
			}
			if (result.status === 204 || result.status === 404) {
				setProjects((current) => current.filter(({ id }) => id !== project.id))
				setStatus(`Deleted “${project.name}”`)
				go({ kind: 'all' })
				focusLater('#view-heading')
				return null
			}
			return failure(result, "Couldn't delete the project").message
		} catch {
			return unreachable
		}
	}

	// Shows at once; goes back and says so if it couldn't be saved.
	const toggleStar = async (project: Project) => {
		const starred = !project.starred
		const before = projects
		// A new star goes last among the tabs; unstarring closes the gap.
		const setStar = (on: boolean) =>
			setProjects((current) => {
				const last = Math.max(0, ...current.map(({ tab }) => tab ?? 0))
				return current.map((each) =>
					each.id === project.id
						? { ...each, starred: on, tab: on ? last + 1 : null }
						: !on && each.tab && project.tab && each.tab > project.tab
							? { ...each, tab: each.tab - 1 }
							: each
				)
			})
		startAction(null)
		setStar(starred)
		try {
			const star = api.projects({ id: project.id }).star
			const result = starred ? await star.put() : await star.delete()
			if (result.status === 401) return onSignedOut()
			if (result.status !== 204) {
				setProjects(before)
				setProblem(`${project.name} wasn't ${starred ? 'starred' : 'unstarred'}: ${sentence(failure(result, "the server couldn't save it").message)}`)
			}
		} catch {
			setProjects(before)
			setProblem(`${project.name} wasn't ${starred ? 'starred' : 'unstarred'}: ${sentence(unreachable.toLowerCase())}`)
		}
	}

	// ── Counts, and the shell ────────────────────────────────────────────────

	const counts = useMemo(() => {
		const byProject = new Map<number, { open: number; done: number }>()
		for (const project of projects) byProject.set(project.id, { open: 0, done: 0 })
		let mine = 0
		for (const todo of todos) {
			if (todo.projectId === null) mine += todo.done ? 0 : 1
			const tally = todo.projectId === null ? undefined : byProject.get(todo.projectId)
			if (tally) tally[todo.done ? 'done' : 'open']++
		}
		return {
			byProject,
			open: {
				mine,
				all: todos.filter(({ done }) => !done).length,
				byProject: new Map([...byProject].map(([id, { open }]) => [id, open]))
			}
		}
	}, [todos, projects])

	const tabs = useMemo(
		() =>
			projects
				.filter(({ starred }) => starred)
				.sort((a, b) => (a.tab ?? 0) - (b.tab ?? 0)),
		[projects]
	)

	const sidebar = (
		<Sidebar
			view={view}
			go={go}
			projects={projects}
			openCounts={counts.open}
			onToggleStar={toggleStar}
			onDropTodo={move}
			tables={tables}
		/>
	)
	const currentProject = view.kind === 'project' ? projects.find(({ id }) => id === view.id) : undefined
	const scoped = (view: View) =>
		view.kind === 'mine'
			? todos.filter(({ projectId }) => projectId === null)
			: view.kind === 'project'
				? todos.filter(({ projectId }) => projectId === view.id)
				: todos

	const statusLine = (
		<>
			<p className="min-h-5 text-sm text-green-700 [overflow-wrap:anywhere]" role="status">
				{status}
			</p>
			{problem && (
				<p className="text-sm text-destructive" role="alert">
					{problem}
				</p>
			)}
		</>
	)

	// The tables' pages (change 07).
	const tableView = view.kind === 'newTable' || view.kind === 'table' || view.kind === 'tableColumns' || view.kind === 'tableImport'
	const currentTable = 'id' in view && view.kind !== 'project' ? tables?.find(({ id }) => id === view.id) : undefined
	const tableContent = !tableView ? null : tables === undefined ? (
		<p className="text-sm text-muted-foreground" role="status">
			Loading tables…
		</p>
	) : view.kind === 'newTable' ? (
		<>
			<Designer
				tables={tables}
				onCreated={(table) => setTables((current) => [...(current ?? []), table])}
				onOpen={(table) => {
					go({ kind: 'table', id: table.id })
					focusLater('#view-heading')
				}}
				onStatus={setStatus}
			/>
			{statusLine}
		</>
	) : !currentTable ? (
		<p className="text-sm text-muted-foreground">This table doesn't exist. It may have been removed.</p>
	) : view.kind === 'tableColumns' ? (
		<>
			<ColumnsPage
				table={currentTable}
				tables={tables}
				view={view}
				go={go}
				onChanged={async () => void (await refreshTables())}
				onStatus={setStatus}
			/>
			{statusLine}
		</>
	) : view.kind === 'tableImport' ? (
		<>
			<ImportPage
				table={currentTable}
				view={view}
				go={go}
				onChanged={async () => (await refreshTables())?.find(({ id }) => id === currentTable.id)}
				onStatus={setStatus}
			/>
			{statusLine}
		</>
	) : (
		<>
			{statusLine}
			<TablePage key={currentTable.id} table={currentTable} tables={tables} view={view} go={go} onStatus={setStatus} />
		</>
	)

	const content = tableContent ?? (
		loadState === 'loading' ? (
			<p className="text-sm text-muted-foreground" role="status">
				Loading todos…
			</p>
		) : loadState === 'failed' ? (
			<p className="text-sm text-destructive" role="alert">
				Couldn't load the todos. Reload the page to try again.
			</p>
		) : view.kind === 'projects' ? (
			<>
				<ProjectsPage
					projects={projects}
					counts={counts.byProject}
					view={view}
					go={go}
					onCreate={createProject}
					onToggleStar={toggleStar}
					activity={activity}
				/>
				{statusLine}
			</>
		) : view.kind === 'project' && !currentProject ? (
			<p className="text-sm text-muted-foreground">This project doesn't exist. It may have been deleted.</p>
		) : (
			<TaskView
				view={view}
				heading={
					currentProject ? (
						<ProjectHeader
							project={currentProject}
							onToggleStar={toggleStar}
							onRename={(name) => renameProject(currentProject, name)}
							onDelete={() => deleteProject(currentProject)}
							activity={activity}
						/>
					) : (
						<div className="flex flex-wrap items-baseline gap-2">
							<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
								{view.kind === 'mine' ? MY_TASKS : 'All tasks'}
							</h2>
							<span className="text-xs text-muted-foreground">
								{view.kind === 'mine' ? 'Personal tasks, not in a project' : 'Everything, across My tasks and every project'}
							</span>
						</div>
					)
				}
				statusLine={statusLine}
				todos={scoped(view)}
				allTodos={todos}
				projects={projects}
				rowErrors={rowErrors}
				activity={activity}
				onAdd={add}
				onRename={rename}
				onToggle={(id, done) => change(id, { done })}
				onPrioritise={(id, priority) => change(id, { priority })}
				onMove={move}
				onMoveMany={moveMany}
				onDelete={remove}
				onGone={(id) => {
					focusAfterRemoving(id)
					forget([id])
				}}
			/>
		))

	return (
		<div className="grid min-h-svh md:grid-cols-[15rem_minmax(0,1fr)]">
			{/* Full height, beside everything else: the app name, then the views. */}
			<aside className="hidden border-r bg-muted/40 md:block">
				<div className="sticky top-0 flex max-h-svh flex-col overflow-y-auto">
					<AppName className="flex px-4 pt-4 pb-2" />
					{sidebar}
				</div>
			</aside>
			<div className="flex min-w-0 flex-col">
				<TopBar user={user} onSignOut={onSignOut} sidebar={sidebar} />
				<main className="min-w-0 px-4 pb-6 md:px-6">
					<div className="flex flex-col gap-3 pt-3">
						<StarredTabs view={view} go={go} projects={tabs} onUnstar={toggleStar} />
						{content}
					</div>
				</main>
			</div>
		</div>
	)
}
