import { FolderClosed, Folders, ListChecks, ListTodo, LogOut, Menu, Moon, Plus, Sheet as Sheet2, Star, Sun, Table2, User, X } from 'lucide-react'
import { type DragEvent, type MouseEvent, type ReactNode, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'
import { MY_TASKS, type Project, type User as Person } from './api'
import { useFocusAfterRender } from './focus'
import { TODO_DRAG_TYPE } from './TaskRow'
import { applyTheme, currentTheme, type Theme } from './theme'
import { pathOf, sameView, type View } from './view'

// A link to a view that changes the view in place (a modified click still opens a new tab).
export function ViewLink({
	view,
	current,
	go,
	className,
	children,
	...rest
}: {
	view: View
	current: View
	go: (view: View) => void
	className?: string
	children: ReactNode
	'aria-describedby'?: string
	'data-view'?: string
}) {
	const onClick = (event: MouseEvent) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
		event.preventDefault()
		go(view)
	}
	return (
		<a href={pathOf(view)} aria-current={sameView(view, current) ? 'page' : undefined} onClick={onClick} className={className} {...rest}>
			{children}
		</a>
	)
}

export function StarButton({ project, onToggle, className }: { project: Project; onToggle: (project: Project) => void; className?: string }) {
	return (
		<Button
			type="button"
			variant="ghost"
			size="icon-xs"
			aria-label={`${project.starred ? 'Unstar' : 'Star'} ${project.name}`}
			onClick={() => onToggle(project)}
			className={cn('text-muted-foreground', project.starred && 'text-amber-600', className)}
		>
			<Star aria-hidden="true" className={cn(project.starred && 'fill-current')} />
		</Button>
	)
}

type SidebarProps = {
	view: View
	go: (view: View) => void
	projects: Project[]
	openCounts: { mine: number; all: number; byProject: Map<number, number> }
	onToggleStar: (project: Project) => void
	// A todo dragged onto My tasks (null) or a project.
	onDropTodo: (todoId: number, projectId: number | null) => void
	// Tables people made (change 07), listed under their module.
	tables?: { id: number; name: string; module: { id: number; name: string } }[]
}

const entry =
	'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground'

export function Sidebar({ view, go, projects, openCounts, onToggleStar, onDropTodo, tables = [] }: SidebarProps) {
	const [dropTarget, setDropTarget] = useState<string | null>(null)
	// The sidebar is drawn twice (beside the page, and in the phone menu): ids must differ.
	const uid = useId()

	// My tasks and each project accept a dragged todo.
	const dropProps = (key: string, projectId: number | null) => ({
		onDragOver: (event: DragEvent) => {
			if (!event.dataTransfer.types.includes(TODO_DRAG_TYPE)) return
			event.preventDefault()
			event.dataTransfer.dropEffect = 'move'
			setDropTarget(key)
		},
		onDragLeave: () => setDropTarget((current) => (current === key ? null : current)),
		onDrop: (event: DragEvent) => {
			const id = Number(event.dataTransfer.getData(TODO_DRAG_TYPE))
			setDropTarget(null)
			if (!id) return
			event.preventDefault()
			onDropTodo(id, projectId)
		},
		className: cn(
			'flex items-center gap-1 rounded-md border border-dashed border-transparent transition-colors',
			dropTarget === key && 'border-sky-400 bg-sky-50'
		)
	})

	const count = (id: string, open: number) => (
		<span id={id} aria-hidden="true" className="ml-auto rounded-full bg-muted px-2 text-xs text-neutral-700 dark:text-neutral-300">
			{open}
			<span className="sr-only"> open</span>
		</span>
	)

	return (
		<nav aria-label="Sidebar" className="flex flex-col gap-1 p-2">
			<ul className="flex flex-col gap-0.5">
				<li {...dropProps('mine', null)}>
					<ViewLink view={{ kind: 'mine' }} current={view} go={go} className={entry} aria-describedby={`${uid}-count-mine`} data-view="mine">
						<User aria-hidden="true" className="size-4" /> {MY_TASKS}
						{count(`${uid}-count-mine`, openCounts.mine)}
					</ViewLink>
				</li>
				<li className="flex">
					<ViewLink view={{ kind: 'all' }} current={view} go={go} className={entry} aria-describedby={`${uid}-count-all`} data-view="all">
						<ListChecks aria-hidden="true" className="size-4" /> All tasks
						{count(`${uid}-count-all`, openCounts.all)}
					</ViewLink>
				</li>
			</ul>
			<ul className="mt-3 flex flex-col gap-0.5">
				<li className="flex">
					<ViewLink view={{ kind: 'projects' }} current={view} go={go} className={entry} aria-describedby={`${uid}-count-projects`} data-view="projects">
						<Folders aria-hidden="true" className="size-4" /> Projects
						<span id={`${uid}-count-projects`} aria-hidden="true" className="ml-auto rounded-full bg-muted px-2 text-xs text-neutral-700 dark:text-neutral-300">
							{projects.length}
							<span className="sr-only"> projects</span>
						</span>
					</ViewLink>
				</li>
				{projects.map((project) => (
					<li key={project.id} {...dropProps(`project-${project.id}`, project.id)}>
						<ViewLink
							view={{ kind: 'project', id: project.id }}
							current={view}
							go={go}
							className={cn(entry, 'pl-6')}
							aria-describedby={`${uid}-count-project-${project.id}`}
						>
							<FolderClosed aria-hidden="true" className="size-4 shrink-0" />
							<span className="min-w-0 [overflow-wrap:anywhere]">{project.name}</span>
						</ViewLink>
						{/* As in the prototype: name, star, then the open count. */}
						<StarButton project={project} onToggle={onToggleStar} />
						<span className="w-8 shrink-0 pr-2 text-right">
							{count(`${uid}-count-project-${project.id}`, openCounts.byProject.get(project.id) ?? 0)}
						</span>
					</li>
				))}
			</ul>
			<TablesSection view={view} go={go} tables={tables} uid={uid} />
		</nav>
	)
}

// Tables under their module, and New table (change 07).
function TablesSection({ view, go, tables, uid }: Pick<SidebarProps, 'view' | 'go'> & { tables: NonNullable<SidebarProps['tables']>; uid: string }) {
	const modules = [...new Map(tables.map((table) => [table.module.id, table.module])).values()]
	const current = view.kind === 'table' || view.kind === 'tableColumns' || view.kind === 'tableImport' ? view.id : null
	return (
		<div className="mt-3 flex flex-col gap-0.5">
			<p id={`${uid}-tables`} className="flex items-center gap-2 px-2 py-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
				<Table2 aria-hidden="true" className="size-3.5" /> Tables
			</p>
			<ul aria-labelledby={`${uid}-tables`} className="flex flex-col gap-0.5">
				{modules.map((module) => (
					<li key={module.id}>
						<p id={`${uid}-module-${module.id}`} className="px-2 pt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
							{module.name}
						</p>
						<ul aria-labelledby={`${uid}-module-${module.id}`} className="flex flex-col gap-0.5">
							{tables
								.filter((table) => table.module.id === module.id)
								.map((table) => (
									<li key={table.id} className="flex">
										<ViewLink
											view={{ kind: 'table', id: table.id }}
											current={current === table.id ? { kind: 'table', id: table.id } : view}
											go={go}
											className={cn(entry, 'pl-4')}
										>
											<Sheet2 aria-hidden="true" className="size-4 shrink-0" />
											<span className="min-w-0 [overflow-wrap:anywhere]">{table.name}</span>
										</ViewLink>
									</li>
								))}
						</ul>
					</li>
				))}
				<li className="flex">
					<ViewLink view={{ kind: 'newTable' }} current={view} go={go} className={entry}>
						<Plus aria-hidden="true" className="size-4" /> New table
					</ViewLink>
				</li>
			</ul>
		</div>
	)
}

// The app's name: at the top of the sidebar, and in the top bar on a phone
// (only one is shown, so there is one level-1 heading).
export function AppName({ className }: { className?: string }) {
	return (
		<h1 className={cn('items-center gap-2 text-base font-semibold', className)}>
			<ListTodo aria-hidden="true" className="size-4" />
			Todos
		</h1>
	)
}

type TopBarProps = {
	user: Person
	onSignOut: () => void
	sidebar: ReactNode
}

// Over the body only: who is signed in and Sign out; on a phone, the menu button and the app name.
export function TopBar({ user, onSignOut, sidebar }: TopBarProps) {
	const [menuOpen, setMenuOpen] = useState(false)
	return (
		<header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 md:px-6">
			<Sheet open={menuOpen} onOpenChange={setMenuOpen}>
				<SheetTrigger asChild>
					<Button type="button" variant="ghost" size="icon" aria-label="Open menu" className="md:hidden">
						<Menu aria-hidden="true" />
					</Button>
				</SheetTrigger>
				<SheetContent side="left" className="w-72 p-0">
					<SheetHeader className="border-b">
						<SheetTitle>Todos</SheetTitle>
						<SheetDescription className="sr-only">Views and projects</SheetDescription>
					</SheetHeader>
					{/* Choosing a view closes the menu. */}
					<div onClickCapture={(event) => (event.target as HTMLElement).closest('a') && setMenuOpen(false)}>{sidebar}</div>
				</SheetContent>
			</Sheet>
			<AppName className="flex md:hidden" />
			<AccountMenu user={user} onSignOut={onSignOut} />
		</header>
	)
}

type TabsProps = {
	view: View
	go: (view: View) => void
	// Starred projects, in the order they were starred.
	projects: Project[]
	onUnstar: (project: Project) => void
}

// My starred projects as tabs, at the top of the body.
export function StarredTabs({ view, go, projects, onUnstar }: TabsProps) {
	const focusLater = useFocusAfterRender()
	if (!projects.length) return null
	// Closing a tab: focus goes to the next tab, else the previous, else the view's first control.
	const close = (project: Project) => {
		const index = projects.findIndex(({ id }) => id === project.id)
		const neighbour = projects[index + 1] ?? projects[index - 1]
		focusLater([
			...(neighbour ? [`[data-tab="${neighbour.id}"] a`] : []),
			'#new-todo-title',
			'main button:not([disabled])'
		])
		onUnstar(project)
	}
	return (
		<nav aria-label="Starred projects" className="min-w-0 overflow-x-auto border-b">
			<ul className="flex gap-0.5">
				{projects.map((project) => {
					const current = sameView(view, { kind: 'project', id: project.id })
					return (
						<li
							key={project.id}
							data-tab={project.id}
							className={cn(
								'-mb-px flex shrink-0 items-center gap-1 rounded-t-lg border border-transparent px-2 py-1 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
								current && 'border-border border-b-background bg-background font-medium text-foreground hover:bg-background'
							)}
						>
							<Star aria-hidden="true" className="size-3.5 fill-current text-amber-600" />
							<ViewLink view={{ kind: 'project', id: project.id }} current={view} go={go} className="max-w-48 truncate py-1">
								{project.name}
							</ViewLink>
							<Button type="button" variant="ghost" size="icon-xs" aria-label={`Unstar ${project.name}`} onClick={() => close(project)}>
								<X aria-hidden="true" />
							</Button>
						</li>
					)
				})}
			</ul>
		</nav>
	)
}

// "real-owner@example.com" → "RO"; "sam@example.com" → "SA". Words without letters are skipped.
export const initialsOf = (email: string) => {
	const words = email.split('@')[0].split(/[._+-]+/).filter((word) => /\p{L}/u.test(word))
	const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)
	return letters.toUpperCase()
}

// The round avatar with my initials; its menu has my email, the theme and Sign out.
export function AccountMenu({ user, onSignOut }: { user: Person; onSignOut: () => void }) {
	const [theme, setTheme] = useState<Theme>(currentTheme)
	const choose = (next: string) => {
		applyTheme(next as Theme)
		setTheme(next as Theme)
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					aria-label="Account"
					title={user.email}
					className="ml-auto size-8 rounded-full bg-sky-100 p-0 text-xs font-semibold text-sky-900 hover:bg-sky-200 dark:bg-sky-900 dark:text-sky-100"
				>
					<span aria-hidden="true">{initialsOf(user.email)}</span>
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-64">
				<DropdownMenuLabel className="font-normal">
					<span className="block text-xs text-muted-foreground">Signed in as</span>
					<span className="account-email block [overflow-wrap:anywhere]">{user.email}</span>
				</DropdownMenuLabel>
				<DropdownMenuSeparator />
				<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Theme</DropdownMenuLabel>
				<DropdownMenuRadioGroup value={theme} onValueChange={choose}>
					<DropdownMenuRadioItem value="light" onSelect={(event) => event.preventDefault()}>
						<Sun aria-hidden="true" /> Light
					</DropdownMenuRadioItem>
					<DropdownMenuRadioItem value="dark" onSelect={(event) => event.preventDefault()}>
						<Moon aria-hidden="true" /> Dark
					</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onSelect={onSignOut}>
					<LogOut aria-hidden="true" /> Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}
