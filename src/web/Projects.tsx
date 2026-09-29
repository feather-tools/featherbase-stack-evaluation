import { ChevronRight, FolderClosed, Plus } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Project } from './api'
import { errorIdFor } from './focus'
import { StarButton, ViewLink } from './Shell'
import type { View } from './view'

// What a project action came to: null when it worked, or why it didn't.
export type Outcome = string | null

type PageProps = {
	projects: Project[]
	counts: Map<number, { open: number; done: number }>
	view: View
	go: (view: View) => void
	onCreate: (name: string) => Promise<Outcome>
	onToggleStar: (project: Project) => void
	// Another action started: earlier feedback here is out of date.
	activity: number
}

// Every project with its open and done counts, and New project.
export function ProjectsPage({ projects, counts, view, go, onCreate, onToggleStar, activity }: PageProps) {
	const [creating, setCreating] = useState(false)
	const [name, setName] = useState('')
	const [error, setError] = useState<string | null>(null)
	const busy = useRef(false)
	const newProjectButton = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(false)

	useEffect(() => setError(null), [activity])
	useEffect(() => {
		if (!creating && returnFocus.current) {
			returnFocus.current = false
			newProjectButton.current?.focus()
		}
	}, [creating])

	const close = () => {
		returnFocus.current = true
		setCreating(false)
		setName('')
		setError(null)
	}

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		if (!name.trim() || busy.current) return
		busy.current = true
		try {
			const outcome = await onCreate(name)
			if (outcome === null) close()
			else setError(outcome)
		} finally {
			busy.current = false
		}
	}

	return (
		<section aria-labelledby="view-heading" className="flex flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 id="view-heading" tabIndex={-1} className="text-lg font-semibold outline-none">
					Projects
				</h2>
				{!creating && (
					<Button type="button" ref={newProjectButton} onClick={() => setCreating(true)}>
						<Plus aria-hidden="true" /> New project
					</Button>
				)}
			</div>
			{creating && (
				<form className="flex flex-wrap gap-2" onSubmit={submit}>
					<Input
						className="min-w-0 flex-[1_1_12rem]"
						aria-label="New project name"
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? errorIdFor('new-project-name') : undefined}
						placeholder="Project name"
						autoFocus
						value={name}
						onChange={(event) => {
							setName(event.target.value)
							setError(null)
						}}
						onKeyDown={(event) => event.key === 'Escape' && close()}
					/>
					<Button type="submit" disabled={!name.trim()}>
						Create project
					</Button>
					<Button type="button" variant="outline" onClick={close}>
						Cancel
					</Button>
				</form>
			)}
			{error && (
				<p className="text-sm text-destructive" role="alert" id={errorIdFor('new-project-name')}>
					{error}
				</p>
			)}
			{projects.length ? (
				<ul aria-label="Every project" className="rounded-lg border bg-card">
					{projects.map((project) => {
						const { open, done } = counts.get(project.id) ?? { open: 0, done: 0 }
						return (
							<li key={project.id} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
								<StarButton project={project} onToggle={onToggleStar} />
								<FolderClosed aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
								<ViewLink
									view={{ kind: 'project', id: project.id }}
									current={view}
									go={go}
									className="min-w-0 flex-1 [overflow-wrap:anywhere] hover:underline"
									aria-describedby={`project-${project.id}-counts`}
								>
									{project.name}
								</ViewLink>
								<span id={`project-${project.id}-counts`} className="shrink-0 text-xs text-muted-foreground">
									{open} open · {done} done
								</span>
								<ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
							</li>
						)
					})}
				</ul>
			) : (
				<p className="text-sm text-muted-foreground">No projects yet</p>
			)}
		</section>
	)
}

type HeaderProps = {
	project: Project
	onToggleStar: (project: Project) => void
	onRename: (name: string) => Promise<Outcome>
	onDelete: () => Promise<Outcome>
	activity: number
}

// A project view's heading: its name, star, Rename project and Delete project.
export function ProjectHeader({ project, onToggleStar, onRename, onDelete, activity }: HeaderProps) {
	const [renaming, setRenaming] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)
	const renameButton = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(false)

	useEffect(() => setError(null), [activity])
	// A different project: its own heading, nothing half-done.
	useEffect(() => {
		setRenaming(null)
		setError(null)
	}, [project.id])
	useEffect(() => {
		if (renaming === null && returnFocus.current) {
			returnFocus.current = false
			renameButton.current?.focus()
		}
	}, [renaming])

	const closeRename = () => {
		returnFocus.current = true
		setRenaming(null)
		setError(null)
	}

	const save = async (event: FormEvent) => {
		event.preventDefault()
		if (!renaming?.trim()) return
		const outcome = await onRename(renaming)
		if (outcome === null) closeRename()
		else setError(outcome)
	}

	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2">
				<h2 id="view-heading" tabIndex={-1} className="min-w-0 text-lg font-semibold [overflow-wrap:anywhere] outline-none">
					{project.name}
				</h2>
				<StarButton project={project} onToggle={onToggleStar} />
				<span className="text-xs text-muted-foreground">Project</span>
			</div>
			{renaming === null ? (
				<div className="flex flex-wrap gap-2">
					<Button type="button" variant="outline" size="sm" ref={renameButton} onClick={() => setRenaming(project.name)}>
						Rename project
					</Button>
					<Button
						type="button"
						variant="outline"
						size="sm"
						aria-describedby={error ? errorIdFor('project') : undefined}
						onClick={async () => setError(await onDelete())}
					>
						Delete project
					</Button>
				</div>
			) : (
				<form className="flex flex-wrap gap-2" onSubmit={save}>
					<Input
						className="min-w-0 flex-[1_1_12rem]"
						aria-label="Project name"
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? errorIdFor('project') : undefined}
						value={renaming}
						autoFocus
						onChange={(event) => {
							setRenaming(event.target.value)
							setError(null)
						}}
						onKeyDown={(event) => event.key === 'Escape' && closeRename()}
					/>
					<Button type="submit" disabled={!renaming.trim()}>
						Save name
					</Button>
					<Button type="button" variant="outline" onClick={closeRename}>
						Cancel
					</Button>
				</form>
			)}
			{error && (
				<p className="text-sm text-destructive" role="alert" id={errorIdFor('project')}>
					{error}
				</p>
			)}
		</div>
	)
}
