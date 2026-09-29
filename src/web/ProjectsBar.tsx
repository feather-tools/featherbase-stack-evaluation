import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api, failure, newRequestId, type Project, unreachable } from './api'
import { errorIdFor, useFocusAfterRender } from './focus'

// Which todos are shown: every project, none, or one project.
export type ProjectView = 'all' | 'none' | number

type Props = {
	projects: Project[]
	view: ProjectView
	onView: (view: ProjectView) => void
	onChanged: (projects: Project[]) => void
	onSignedOut: () => void
	// A project action started: earlier feedback is out of date.
	onActivity: () => void
}

export function ProjectsBar({ projects, view, onView, onChanged, onSignedOut, onActivity }: Props) {
	const [newName, setNewName] = useState('')
	const [createError, setCreateError] = useState<string | null>(null)
	// One create at a time, and the same request id until it succeeds or the name changes.
	const creating = useRef(false)
	const requestId = useRef<string | null>(null)
	const [renaming, setRenaming] = useState<string | null>(null)
	const [projectError, setProjectError] = useState<string | null>(null)
	const newNameField = useRef<HTMLInputElement>(null)
	// When the rename form closes, focus goes back to Rename project.
	const renameButton = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(false)
	const focusLater = useFocusAfterRender()

	useEffect(() => {
		if (renaming === null && returnFocus.current) {
			returnFocus.current = false
			renameButton.current?.focus()
		}
	}, [renaming])

	const closeRename = () => {
		returnFocus.current = true
		setRenaming(null)
		setProjectError(null)
	}

	const selected = typeof view === 'number' ? projects.find((project) => project.id === view) : undefined

	const create = async (event: FormEvent) => {
		event.preventDefault()
		if (!newName.trim() || creating.current) return
		creating.current = true
		onActivity()
		setProjectError(null)
		requestId.current ??= newRequestId()
		try {
			const result = await api.projects.post({ name: newName, requestId: requestId.current })
			const { data, status } = result
			if (status === 401) return onSignedOut()
			if (data) {
				onChanged(sortByName([...projects.filter((project) => project.id !== data.id), data]))
				setNewName('')
				setCreateError(null)
				requestId.current = null
				newNameField.current?.focus()
			} else {
				setCreateError(failure(result, "Couldn't create the project").message)
			}
		} catch {
			setCreateError(unreachable)
		} finally {
			creating.current = false
		}
	}

	const saveName = async (event: FormEvent) => {
		event.preventDefault()
		if (!selected || !renaming?.trim()) return
		onActivity()
		setCreateError(null)
		try {
			const result = await api.projects({ id: selected.id }).patch({ name: renaming })
			const { data, status } = result
			if (status === 401) return onSignedOut()
			if (data) {
				onChanged(sortByName(projects.map((project) => (project.id === data.id ? data : project))))
				closeRename()
			} else {
				setProjectError(failure(result, "Couldn't rename the project").message)
			}
		} catch {
			setProjectError(unreachable)
		}
	}

	const remove = async () => {
		if (!selected) return
		onActivity()
		setCreateError(null)
		try {
			const result = await api.projects({ id: selected.id }).delete()
			if (result.status === 401) return onSignedOut()
			if (result.status === 204 || result.status === 404) {
				onChanged(projects.filter((project) => project.id !== selected.id))
				onView('all')
				setProjectError(null)
				focusLater('[data-project-view="all"]')
			} else {
				setProjectError(failure(result, "Couldn't delete the project").message)
			}
		} catch {
			setProjectError(unreachable)
		}
	}

	const choose = (next: ProjectView) => {
		onView(next)
		setRenaming(null)
		setProjectError(null)
	}

	const viewButton = (label: string, target: ProjectView) => (
		<button
			key={String(target)}
			type="button"
			data-project-view={target}
			aria-pressed={view === target}
			onClick={() => choose(target)}
		>
			{label}
		</button>
	)

	return (
		<section className="projects" aria-label="Projects">
			<nav className="project-views" aria-label="Show projects">
				{viewButton('All projects', 'all')}
				{viewButton('No project', 'none')}
				{projects.map((project) => viewButton(project.name, project.id))}
			</nav>

			<form className="new-project" onSubmit={create}>
				<input
					ref={newNameField}
					aria-label="New project name"
					aria-invalid={createError ? true : undefined}
					aria-describedby={createError ? errorIdFor('new-project-name') : undefined}
					placeholder="New project"
					value={newName}
					onChange={(event) => {
						setNewName(event.target.value)
						setCreateError(null)
						requestId.current = null
					}}
				/>
				<button type="submit" disabled={!newName.trim()}>
					Create project
				</button>
			</form>
			{createError && (
				<p className="error" role="alert" id={errorIdFor('new-project-name')}>
					{createError}
				</p>
			)}

			{selected &&
				(renaming === null ? (
					<div className="project-actions">
						<button type="button" ref={renameButton} onClick={() => setRenaming(selected.name)}>
							Rename project
						</button>
						<button
							type="button"
							aria-describedby={projectError ? errorIdFor('project') : undefined}
							onClick={remove}
						>
							Delete project
						</button>
					</div>
				) : (
					<form className="project-actions" onSubmit={saveName}>
						<input
							aria-label="Project name"
							aria-invalid={projectError ? true : undefined}
							aria-describedby={projectError ? errorIdFor('project') : undefined}
							value={renaming}
							autoFocus
							onChange={(event) => {
								setRenaming(event.target.value)
								setProjectError(null)
							}}
							onKeyDown={(event) => event.key === 'Escape' && closeRename()}
						/>
						<button type="submit" disabled={!renaming.trim()}>
							Save name
						</button>
						<button type="button" onClick={closeRename}>
							Cancel
						</button>
					</form>
				))}
			{projectError && (
				<p className="error" role="alert" id={errorIdFor('project')}>
					{projectError}
				</p>
			)}
		</section>
	)
}

const sortByName = (projects: Project[]) =>
	[...projects].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id)
