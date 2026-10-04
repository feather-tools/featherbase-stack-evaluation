import { Ellipsis, Folder, Pencil, Trash2, User } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { MY_TASKS, type Priority, type Project, priorities, priorityLabels, nextPriority, sentence, type Todo } from './api'
import { PriorityBadge } from './PriorityBadge'

// What happened to a rename, as the list reports it back.
export type RenameResult =
	| { kind: 'saved' }
	| { kind: 'conflict'; current: Todo }
	| { kind: 'gone' }
	| { kind: 'failed'; message: string; retryable: boolean }

// The MIME type a dragged todo carries: its id.
export const TODO_DRAG_TYPE = 'application/x-todo-id'

type Props = {
	todo: Todo
	projects: Project[]
	// All tasks labels each row with where it lives.
	showWhere: boolean
	// Any task is selected: every row shows its selection box.
	selecting: boolean
	selected: boolean
	onSelect: (selected: boolean) => void
	// A failed one-click change (done, priority, move), shown on the row.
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

export function TaskRow(props: Props) {
	const { todo, projects, showWhere, selecting, selected, onSelect, rowError, onRename, onToggle, onPrioritise, onMove, onDelete, onGone } = props
	const [draft, setDraft] = useState<string | null>(null)
	const [state, setState] = useState<EditState>({ kind: 'editing' })
	// The version the rename started from; after a conflict, the one I chose to overwrite.
	const baseVersion = useRef(todo.version)
	const saving = useRef(false)
	// When the editor closes, focus goes back to this todo's Task actions button.
	const actionsButton = useRef<HTMLButtonElement>(null)
	const returnFocus = useRef(false)
	// Rename, Move to or Delete was chosen: the editor or the list places focus,
	// not the menu's own return to its button (which may be gone).
	const handingOffFocus = useRef(false)

	useEffect(() => {
		if (draft === null && returnFocus.current) {
			returnFocus.current = false
			actionsButton.current?.focus()
		}
	}, [draft])

	const titleId = `todo-${todo.id}-title`
	const editorErrorId = `todo-${todo.id}-editor-error`
	const rowErrorId = `todo-${todo.id}-error`
	// Row controls keep their fixed names; the title says which todo they are for.
	const describedBy = rowError ? `${titleId} ${rowErrorId}` : titleId
	const project = projects.find(({ id }) => id === todo.projectId)
	const standsOut = todo.priority === 'high' && !todo.done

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
		const saveLabel = state.kind === 'conflict' ? 'Save mine anyway' : state.kind === 'failed' && state.retryable ? 'Retry' : 'Save'
		return (
			<li className="flex flex-col gap-2 border-b px-3 py-2.5 last:border-b-0" data-todo-id={todo.id}>
				<form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
					<Input
						className="min-w-0 flex-[1_1_12rem]"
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
					<span className="flex gap-2">
						{state.kind !== 'gone' && (
							<Button type="submit" disabled={!draft.trim()}>
								{saveLabel}
							</Button>
						)}
						<Button type="button" variant="outline" onClick={close}>
							Cancel
						</Button>
					</span>
				</form>
				{state.kind === 'failed' && (
					<p className="text-sm text-destructive" role="alert" id={editorErrorId}>
						Not saved: {sentence(state.message)} Your text is still here{state.retryable ? '' : ' to fix'}.
					</p>
				)}
				{state.kind === 'conflict' && (
					<p className="text-sm text-destructive" role="alert" id={editorErrorId}>
						Not saved: {state.current.updatedBy?.email ?? 'someone else'} changed it first, to:{' '}
						<q className="font-medium">{state.current.title}</q>
					</p>
				)}
				{state.kind === 'gone' && (
					<p className="text-sm text-destructive" role="alert" id={editorErrorId}>
						This todo no longer exists: someone deleted it. Your text is kept here.
					</p>
				)}
			</li>
		)
	}

	const destinations = [
		{ id: null, name: MY_TASKS },
		...projects.map(({ id, name }) => ({ id, name }))
	].filter(({ id }) => id !== todo.projectId)

	return (
		<li
			className={cn(
				'group flex items-start gap-3 border-b bg-card px-3 py-2.5 transition-colors duration-150 animate-in fade-in-0 last:border-b-0 hover:bg-muted/40',
				standsOut && 'shadow-[inset_3px_0_0_var(--color-red-500)]'
			)}
			data-todo-id={todo.id}
			data-stands-out={standsOut || undefined}
			draggable
			onDragStart={(event) => {
				event.dataTransfer.setData(TODO_DRAG_TYPE, String(todo.id))
				event.dataTransfer.effectAllowed = 'move'
			}}
		>
			<span className="flex items-center gap-3 pt-1">
				{/* Shown on hover or focus, or while anything is selected. Transparent,
				    not hidden, so it stays in the tab order and shows when focused. */}
				<Checkbox
					aria-label="Select"
					aria-describedby={describedBy}
					checked={selected}
					onCheckedChange={(checked) => onSelect(checked === true)}
					className={cn(
						'transition-opacity duration-150',
						!selecting && 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100'
					)}
				/>
				<Checkbox
					aria-label="Done"
					aria-describedby={describedBy}
					checked={todo.done}
					onCheckedChange={(checked) => onToggle(checked === true)}
					className="size-[1.125rem] rounded-full"
				/>
			</span>
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span
					className={cn(
						'title [overflow-wrap:anywhere]',
						standsOut && 'font-semibold',
						todo.done && 'text-muted-foreground line-through'
					)}
					id={titleId}
					title="Double-click to rename"
					onDoubleClick={open}
				>
					{todo.title}
				</span>
				{todo.titleProblem && <span className="text-xs text-amber-700">{todo.titleProblem}</span>}
				{/* One compact, muted line; who created and changed it is left out on phones. */}
				{(showWhere || todo.createdBy || todo.updatedBy) && (
					<span className="flex min-w-0 gap-x-2 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
						{showWhere && <span className="where max-w-[45%] shrink-0 truncate font-medium">{project?.name ?? MY_TASKS}</span>}
						{todo.createdBy && <span className="truncate max-sm:hidden">Created by {todo.createdBy.email}</span>}
						{todo.updatedBy && <span className="truncate max-sm:hidden">Last changed by {todo.updatedBy.email}</span>}
					</span>
				)}
				{rowError && (
					<span className="text-sm text-destructive" role="alert" id={rowErrorId}>
						{rowError}
					</span>
				)}
			</div>
			<span className="flex items-center gap-1">
				<PriorityBadge
					priority={todo.priority}
					done={todo.done}
					describedBy={describedBy}
					onChoose={() => onPrioritise(nextPriority[todo.priority])}
				/>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button ref={actionsButton} variant="ghost" size="icon-sm" aria-label="Task actions" aria-describedby={describedBy}>
							<Ellipsis aria-hidden="true" />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="end"
						className="min-w-44"
						onCloseAutoFocus={(event) => {
							if (handingOffFocus.current) {
								handingOffFocus.current = false
								event.preventDefault()
							}
						}}
					>
						<DropdownMenuItem
							onSelect={() => {
								handingOffFocus.current = true
								open()
							}}
						>
							<Pencil aria-hidden="true" /> Rename
						</DropdownMenuItem>
						<DropdownMenuSub>
							<DropdownMenuSubTrigger>Priority</DropdownMenuSubTrigger>
							<DropdownMenuSubContent>
								<DropdownMenuRadioGroup value={todo.priority} onValueChange={(value) => onPrioritise(value as Priority)}>
									{priorities.map((priority) => (
										<DropdownMenuRadioItem key={priority} value={priority}>
											{priorityLabels[priority]}
										</DropdownMenuRadioItem>
									))}
								</DropdownMenuRadioGroup>
							</DropdownMenuSubContent>
						</DropdownMenuSub>
						<DropdownMenuSub>
							<DropdownMenuSubTrigger>Move to</DropdownMenuSubTrigger>
							<DropdownMenuSubContent className="max-w-72">
								<DropdownMenuLabel className="sr-only">Move to</DropdownMenuLabel>
								{destinations.map(({ id, name }) => (
									<DropdownMenuItem
										key={id ?? 'mine'}
										onSelect={() => {
											handingOffFocus.current = true
											onMove(id)
										}}
									>
										{id === null ? <User aria-hidden="true" /> : <Folder aria-hidden="true" />}
										<span className="[overflow-wrap:anywhere]">{name}</span>
									</DropdownMenuItem>
								))}
							</DropdownMenuSubContent>
						</DropdownMenuSub>
						<DropdownMenuSeparator />
						<DropdownMenuItem
							variant="destructive"
							onSelect={() => {
								handingOffFocus.current = true
								onDelete()
							}}
						>
							<Trash2 aria-hidden="true" /> Delete
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</span>
		</li>
	)
}
