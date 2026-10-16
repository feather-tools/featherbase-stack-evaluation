import { client } from '~/client'
import { type Data } from '@generated/data'
import { reloadList } from '~/lib/list'
import { useFeedback } from '~/lib/feedback'
import { type FormEvent, useRef, useState } from 'react'
import { ArrowDown, Flag, Minus, MoreHorizontal } from 'lucide-react'
import { cn } from '~/lib/utils'
import { DRAG_TYPE } from '~/components/shell/sidebar'
import { type Destination, destinations } from '~/lib/shell'
import { NEW_TODO_FIELD, focusFirst, neighbours, rowControl } from '~/lib/focus'
import { codeOf, currentOf, describe, isRetryable, statusOf } from '~/lib/api_errors'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Checkbox } from '~/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'

export type Priority = Data.Todo['priority']

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

const NEXT: Record<Priority, Priority> = { low: 'normal', normal: 'high', high: 'low' }

const LISTS = ['Todos', 'Titles to fix']

type Action = 'done' | 'priority' | 'project' | 'rename' | 'delete'

/**
 * The row control focus goes back to after an action: a menu action's is
 * the menu button.
 */
const CONTROL: Record<Action, string> = {
  done: 'done',
  priority: 'priority',
  project: 'actions',
  rename: 'actions',
  delete: 'actions',
}

type Change = { done?: boolean; priority?: Priority; projectId?: number | null }

/**
 * One thing to save for a todo: a change to its done state, priority or
 * project, or deleting it. `message` replaces "Saved" once it's done.
 */
type Job = { action: Exclude<Action, 'rename'>; change?: Change; message?: string }

/**
 * A job asked for while another is saving, folded into the one already
 * waiting: later changes to the same field win, and a delete wins over
 * any change.
 */
function queue(waiting: Job | null, job: Job): Job {
  if (!waiting || job.action === 'delete') return job
  if (waiting.action === 'delete') return waiting
  return {
    action: job.action,
    change: { ...waiting.change, ...job.change },
    message: job.message ?? waiting.message,
  }
}

/**
 * One task (change 06): a selection box that shows on hover or focus (or
 * while a selection is active), the round done check, the title with who
 * added and last changed it, in All tasks where it lives, the priority
 * badge, and the actions menu (rename, priority, move, delete). The row can
 * be dragged onto My tasks or a project in the sidebar.
 *
 * Change 05 still holds: the controls stay enabled while a change saves;
 * a change made meanwhile waits and is saved right after, and "Saved"
 * shows only once everything has been saved. An error about the row shows
 * inside it, tied to its controls. Afterwards focus stays on the control
 * used, or moves to the same control on the next (or previous) todo if
 * this one left the view, or to "New todo title".
 */
export function TodoItem({
  todo,
  projects,
  list,
  showWhere = false,
  selected = false,
  selecting = false,
  onSelect,
}: {
  todo: Data.Todo
  projects: Data.Project[]
  /** The accessible name of the list this row is in. */
  list: string
  /** Label the task with its project or "My tasks" (All tasks). */
  showWhere?: boolean
  selected?: boolean
  /** Whether any task is selected: the selection boxes then stay shown. */
  selecting?: boolean
  onSelect?: (selected: boolean) => void
}) {
  const feedback = useFeedback()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const waiting = useRef<Job | null>(null)
  const row = useRef<HTMLLIElement>(null)
  /** The menu is closing into a rename: keep focus off its button. */
  const renaming = useRef(false)
  /**
   * The checkbox and badge show the requested value while it is being
   * saved; they fall back to the saved value afterwards.
   */
  const [pendingDone, setPendingDone] = useState<boolean | null>(null)
  const [pendingPriority, setPendingPriority] = useState<Priority | null>(null)
  const errorId = `todo-error-${list === 'Todos' ? 'list' : 'fix'}-${todo.id}`
  const priority = pendingPriority ?? todo.priority
  const done = pendingDone ?? todo.done
  const where = destinations(projects)
  const here = where.find((destination) => destination.id === todo.projectId)

  /**
   * Focus the control used, here or in the other list, else the same
   * control on a neighbouring todo, else the add field.
   */
  function focusAfter(action: Action, near: { next?: string; previous?: string }) {
    const control = CONTROL[action]
    focusFirst([
      rowControl(list, todo.id, control),
      ...LISTS.filter((other) => other !== list).map((other) =>
        rowControl(other, todo.id, control)
      ),
      near.next && rowControl(list, near.next, control),
      near.previous && rowControl(list, near.previous, control),
      NEW_TODO_FIELD,
    ])
  }

  function send(job: Job) {
    if (job.change) {
      return client.request('todos.update', { params: { id: todo.id }, body: job.change })
    }
    /**
     * Deleting a todo that is already gone has the outcome asked for.
     */
    return client.request('todos.destroy', { params: { id: todo.id } }).catch((failure) => {
      if (statusOf(failure) !== 404) throw failure
    })
  }

  function takeWaiting() {
    const job = waiting.current
    waiting.current = null
    return job
  }

  /**
   * Saves `job`, then any job asked for meanwhile, one after another, and
   * reloads the list once all are saved. If one fails, the ones after it
   * aren't sent and the row says it wasn't saved.
   */
  async function run(job: Job) {
    if (busy.current) {
      waiting.current = queue(waiting.current, job)
      return
    }
    busy.current = true
    const near = neighbours(row.current)
    let last: Job = job
    let savedAny = false
    setError(null)
    feedback.saving()
    try {
      let next: Job | null = job
      while (next) {
        await send(next)
        savedAny = true
        last = next
        next = takeWaiting()
        if (!next) {
          await reloadList()
          next = takeWaiting()
        }
      }
      if (last.message) feedback.say(last.message)
      else feedback.saved()
      focusAfter(last.action, near)
    } catch (failure) {
      waiting.current = null
      feedback.clear()
      setError(describe(failure))
      if (savedAny) await reloadList()
    } finally {
      busy.current = false
      setPendingDone(null)
      setPendingPriority(null)
    }
  }

  function setPriority(next: Priority) {
    setPendingPriority(next)
    run({ action: 'priority', change: { priority: next } })
  }

  function moveTo(destination: Destination) {
    run({
      action: 'project',
      change: { projectId: destination.id },
      message: `Moved "${todo.title}" to ${destination.title}`,
    })
  }

  /**
   * Closes the editor. Focus goes back to this todo's actions menu button,
   * or, if the todo has gone from the view (reloading showed it was
   * deleted), to a neighbour's, else "New todo title". The neighbours are
   * read before reloading, while the row is still there.
   */
  async function stopEditing({ reload }: { reload: boolean }) {
    const near = neighbours(row.current)
    if (reload) await reloadList()
    setEditing(false)
    focusAfter('rename', near)
  }

  if (editing) {
    return (
      <li className="border-b px-3 py-2 last:border-b-0" data-todo-id={todo.id} ref={row}>
        <RenameForm todo={todo} onDone={stopEditing} />
      </li>
    )
  }

  const describedBy = error ? errorId : undefined
  const standsOut = priority === 'high' && !done

  return (
    <li
      className={cn(
        'group/row relative flex animate-row-in flex-wrap items-center gap-x-3 gap-y-1 border-b bg-background px-3 py-2 transition-colors last:border-b-0 hover:bg-accent/40',
        standsOut && 'bg-red-50/60 shadow-[inset_3px_0_0_var(--color-red-600)] dark:bg-red-950/30',
        selected && 'bg-drop/60'
      )}
      data-todo-id={todo.id}
      data-stands-out={standsOut ? 'true' : undefined}
      ref={row}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ id: todo.id, title: todo.title }))
        event.dataTransfer.effectAllowed = 'move'
      }}
    >
      <Checkbox
        aria-label="Select"
        data-action="select"
        checked={selected}
        onCheckedChange={(value) => onSelect?.(value === true)}
        className={cn(
          'size-3.5 rounded-[3px] opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100',
          (selecting || selected) && 'opacity-100'
        )}
        data-selection-box
      />
      <Checkbox
        aria-label="Done"
        data-action="done"
        aria-describedby={describedBy}
        checked={done}
        onCheckedChange={(value) => {
          setPendingDone(value === true)
          run({ action: 'done', change: { done: value === true } })
        }}
        className="size-5 rounded-full"
      />
      <div className="min-w-0 flex-1 basis-40">
        {/*
          Double-clicking the title opens the editor, as in TodoMVC. The
          actions menu's Rename is the keyboard and screen-reader way.
        */}
        <span
          className={cn(
            'todo__title block text-sm break-words',
            done && 'text-muted-foreground line-through'
          )}
          onDoubleClick={() => !busy.current && setEditing(true)}
        >
          {todo.title}
        </span>
        {todo.titleProblem && (
          <span className="block text-xs text-destructive">{todo.titleProblem}</span>
        )}
        <People todo={todo} />
      </div>
      {showWhere && (
        <span className="shrink-0 text-xs text-muted-foreground" data-where>
          {here?.title ?? 'My tasks'}
        </span>
      )}
      <PriorityBadge
        priority={priority}
        describedBy={describedBy}
        onClick={() => setPriority(NEXT[priority])}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Task actions"
            data-action="actions"
            aria-describedby={describedBy}
            className="text-muted-foreground"
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-44"
          onCloseAutoFocus={(event) => {
            if (renaming.current) {
              renaming.current = false
              event.preventDefault()
            }
          }}
        >
          <DropdownMenuItem
            onSelect={() => {
              if (busy.current) return
              renaming.current = true
              setError(null)
              setEditing(true)
            }}
          >
            Rename
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Priority</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={priority}
            onValueChange={(value) => setPriority(value as Priority)}
          >
            {PRIORITIES.map(({ value, label }) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
          {where
            .filter((destination) => destination.id !== todo.projectId)
            .map((destination) => (
              <DropdownMenuItem key={destination.id ?? 'mine'} onSelect={() => moveTo(destination)}>
                {destination.title}
              </DropdownMenuItem>
            ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => run({ action: 'delete' })}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <p className="basis-full pl-14 text-sm text-destructive" id={errorId} role="alert">
          {error}
        </p>
      )}
    </li>
  )
}

const BADGE: Record<Priority, { icon: typeof Flag; className: string }> = {
  high: {
    icon: Flag,
    className:
      'border-red-300 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-200',
  },
  normal: {
    icon: Minus,
    className:
      'border-border bg-muted text-neutral-700 hover:bg-neutral-200 dark:text-neutral-200 dark:hover:bg-neutral-700',
  },
  low: {
    icon: ArrowDown,
    className:
      'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200',
  },
}

/**
 * The priority as a labelled badge (change 06): High with a flag, Normal,
 * Low with a down arrow, told apart by icon and word, not colour alone.
 * Choosing it moves to the next level: Low → Normal → High → Low.
 */
function PriorityBadge({
  priority,
  describedBy,
  onClick,
}: {
  priority: Priority
  describedBy?: string
  onClick: () => void
}) {
  const { icon: Icon, className } = BADGE[priority]
  const label = PRIORITIES.find(({ value }) => value === priority)!.label
  return (
    <button
      type="button"
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors',
        className
      )}
      aria-label={`Priority: ${label}`}
      aria-describedby={describedBy}
      data-action="priority"
      title="Change priority"
      onClick={onClick}
    >
      <Icon className="size-3" aria-hidden="true" />
      {label}
    </button>
  )
}

/**
 * Who added the task and who last changed it, on one compact muted line.
 * Tasks from before accounts show neither.
 */
function People({ todo }: { todo: Data.Todo }) {
  if (!todo.createdBy && !todo.lastChangedBy) return null
  const parts = [
    todo.createdBy && `Added by ${todo.createdBy.email}`,
    todo.lastChangedBy && `Last changed by ${todo.lastChangedBy.email}`,
  ].filter(Boolean)
  return (
    <span className="block truncate text-xs text-muted-foreground" title={parts.join(' · ')}>
      {parts.map((part, index) => (
        <span key={index}>
          {index > 0 && <span aria-hidden="true"> · </span>}
          <span>{part}</span>
        </span>
      ))}
    </span>
  )
}

type Failure = { message: string; retry: boolean }

/**
 * Renaming. Save (and Enter) are unavailable while the title is blank. The
 * save carries the version the editor was opened on, so a rename never
 * silently overwrites someone else's (change 04):
 *
 * - someone else renamed it first: their title is shown next to mine, my
 *   text stays, and "Save mine anyway" saves it deliberately;
 * - someone else changed something other than the title: my rename is
 *   saved without asking;
 * - someone else deleted it: I'm told, my text stays, nothing is recreated;
 * - the server or database can't be reached: I'm told it wasn't saved, my
 *   text stays, and Retry sends it again.
 *
 * Cancel (or Escape) closes the editor and shows the saved title. When the
 * editor closes, focus returns to the todo's actions button (or, if
 * someone deleted the todo, a neighbour's, else "New todo title"); when a
 * save doesn't go through, focus goes to the title field, which the
 * message is tied to (change 05).
 */
function RenameForm({
  todo,
  onDone,
}: {
  todo: Data.Todo
  /** Close the editor, reloading the list first when it may be out of date. */
  onDone: (options: { reload: boolean }) => Promise<void>
}) {
  const feedback = useFeedback()
  const [title, setTitle] = useState(todo.title)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [theirs, setTheirs] = useState<Data.Todo | null>(null)
  const [gone, setGone] = useState(false)
  const [saving, setSaving] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  /**
   * The version the next save is based on.
   */
  const version = useRef(todo.version)
  const inputId = `todo-title-${todo.id}`
  const messageId = `todo-title-message-${todo.id}`

  const blank = title.trim() === ''

  async function save() {
    if (saving || blank) return
    setSaving(true)
    setFailure(null)
    feedback.saving()
    try {
      await client.request('todos.update', {
        params: { id: todo.id },
        body: { title, version: version.current },
      })
      await finish()
    } catch (error) {
      await handleFailure(error)
      setSaving(false)
    }
  }

  async function handleFailure(error: unknown) {
    if (statusOf(error) === 409 && codeOf(error) === 'E_EDIT_CONFLICT') {
      const current = currentOf<Data.Todo>(error)!
      version.current = current.version
      if (current.title === title.trim()) return finish()
      if (current.title === todo.title) return save()
      setTheirs(current)
    } else if (statusOf(error) === 404) {
      setGone(true)
    } else {
      setFailure({ message: describe(error), retry: isRetryable(error) })
    }
    feedback.clear()
    field.current?.focus()
  }

  async function finish() {
    feedback.saved()
    await onDone({ reload: true })
  }

  /**
   * After a conflict or a deletion the list on screen is out of date, so
   * it is reloaded before the editor closes and focus is placed.
   */
  async function cancel() {
    feedback.clear()
    await onDone({ reload: Boolean(theirs || gone) })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!theirs && !gone) save()
  }

  const message = gone
    ? "This todo was deleted by someone else, so it can't be saved."
    : theirs
      ? 'Someone else renamed this todo while you were editing.'
      : failure?.message

  return (
    <form className="flex flex-wrap items-start gap-2" onSubmit={submit} noValidate>
      <div className="min-w-0 flex-1 basis-56">
        <Input
          id={inputId}
          ref={field}
          aria-label="Todo title"
          value={title}
          autoFocus
          onChange={(event) => {
            setTitle(event.target.value)
            setFailure(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') cancel()
          }}
          aria-invalid={message ? 'true' : 'false'}
          aria-describedby={message ? messageId : undefined}
        />
        {message && (
          <span className="mt-1 block text-sm text-destructive" id={messageId} role="alert">
            {message}
            {theirs && (
              <>
                {' '}
                Their title: <q className="font-medium">{theirs.title}</q>
              </>
            )}
          </span>
        )}
      </div>
      <div className="flex gap-2">
        {theirs ? (
          <Button
            type="button"
            size="sm"
            disabled={saving || blank}
            onClick={() => {
              setTheirs(null)
              save()
            }}
          >
            Save mine anyway
          </Button>
        ) : failure?.retry ? (
          <Button type="button" size="sm" onClick={save}>
            Retry
          </Button>
        ) : (
          <Button type="submit" size="sm" disabled={blank || gone}>
            Save
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
