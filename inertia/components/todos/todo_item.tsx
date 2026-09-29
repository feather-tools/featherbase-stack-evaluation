import { client } from '~/client'
import { type Data } from '@generated/data'
import { reloadList } from '~/lib/list'
import { useFeedback } from '~/lib/feedback'
import { type FormEvent, useRef, useState } from 'react'
import { NEW_TODO_FIELD, focusFirst, neighbours, rowControl } from '~/lib/focus'
import { codeOf, currentOf, describe, isRetryable, statusOf } from '~/lib/api_errors'

export type Priority = Data.Todo['priority']

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

const LISTS = ['Todos', 'Titles to fix']

type Action = 'done' | 'priority' | 'project' | 'rename' | 'delete'

type Change = { done?: boolean; priority?: Priority; projectId?: number | null }

/**
 * One thing to save for a todo: a change to its done state, priority or
 * project, or deleting it.
 */
type Job = { action: Exclude<Action, 'rename'>; change?: Change }

/**
 * A job asked for while another is saving, folded into the one already
 * waiting: later changes to the same field win, and a delete wins over
 * any change.
 */
function queue(waiting: Job | null, job: Job): Job {
  if (!waiting || job.action === 'delete') return job
  if (waiting.action === 'delete') return waiting
  return { action: job.action, change: { ...waiting.change, ...job.change } }
}

/**
 * One todo: done, title (with who added and last changed it, and what's
 * wrong with its title if it predates the title rules), priority, project,
 * Rename and Delete.
 *
 * Change 05: the controls stay enabled while a change saves (a disabled
 * control drops focus). A change made meanwhile waits and is saved right
 * after, so it is never dropped; "Saved" shows only once everything has
 * been saved, and a failure says what wasn't. An error
 * about the row shows inside it, tied to its controls. Afterwards focus
 * stays on the control used, or moves to the same control on the next (or
 * previous) todo if this one left the view, or to "New todo title".
 */
export function TodoItem({
  todo,
  projects,
  list,
}: {
  todo: Data.Todo
  projects: Data.Project[]
  /** The accessible name of the list this row is in. */
  list: string
}) {
  const feedback = useFeedback()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const waiting = useRef<Job | null>(null)
  const row = useRef<HTMLLIElement>(null)
  /**
   * The checkbox and selects show the requested value while it is being
   * saved; they fall back to the saved value afterwards.
   */
  const [pendingDone, setPendingDone] = useState<boolean | null>(null)
  const [pendingPriority, setPendingPriority] = useState<Priority | null>(null)
  const [pendingProject, setPendingProject] = useState<number | null | undefined>(undefined)
  const errorId = `todo-error-${list === 'Todos' ? 'list' : 'fix'}-${todo.id}`

  /**
   * Focus the control used, here or in the other list, else the same
   * control on a neighbouring todo, else the add field.
   */
  function focusAfter(action: Action, near: { next?: string; previous?: string }) {
    focusFirst([
      rowControl(list, todo.id, action),
      ...LISTS.filter((other) => other !== list).map((other) => rowControl(other, todo.id, action)),
      near.next && rowControl(list, near.next, action),
      near.previous && rowControl(list, near.previous, action),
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
    let last: Action = job.action
    let savedAny = false
    setError(null)
    feedback.saving()
    try {
      let next: Job | null = job
      while (next) {
        await send(next)
        savedAny = true
        last = next.action
        next = takeWaiting()
        if (!next) {
          await reloadList()
          next = takeWaiting()
        }
      }
      feedback.saved()
      focusAfter(last, near)
    } catch (failure) {
      waiting.current = null
      feedback.clear()
      setError(describe(failure))
      if (savedAny) await reloadList()
    } finally {
      busy.current = false
      setPendingDone(null)
      setPendingPriority(null)
      setPendingProject(undefined)
    }
  }

  function change(action: Job['action'], body: Change) {
    return run({ action, change: body })
  }

  /**
   * Closes the editor. Focus goes back to this todo's Rename, or, if the
   * todo has gone from the view (reloading showed it was deleted), to a
   * neighbour's Rename, else "New todo title". The neighbours are read
   * before reloading, while the row is still there.
   */
  async function stopEditing({ reload }: { reload: boolean }) {
    const near = neighbours(row.current)
    if (reload) await reloadList()
    setEditing(false)
    focusAfter('rename', near)
  }

  if (editing) {
    return (
      <li className="todo" data-todo-id={todo.id} ref={row}>
        <RenameForm todo={todo} onDone={stopEditing} />
      </li>
    )
  }

  const describedBy = error ? errorId : undefined

  return (
    <li className={todo.done ? 'todo todo--done' : 'todo'} data-todo-id={todo.id} ref={row}>
      <input
        type="checkbox"
        className="todo__check"
        aria-label="Done"
        data-action="done"
        aria-describedby={describedBy}
        checked={pendingDone ?? todo.done}
        onChange={(event) => {
          setPendingDone(event.target.checked)
          change('done', { done: event.target.checked })
        }}
      />
      <div className="todo__text">
        {/*
          Double-clicking the title opens the editor, as in TodoMVC. Single clicks
          and drag-selecting stay free for copying. The Rename button is the
          keyboard and screen-reader way to do the same.
        */}
        <span className="todo__title" onDoubleClick={() => !busy.current && setEditing(true)}>
          {todo.title}
        </span>
        {todo.titleProblem && <span className="todo__problem">{todo.titleProblem}</span>}
        <People todo={todo} />
      </div>
      <div className="todo__controls">
        <PrioritySelect
          label="Priority"
          action="priority"
          describedBy={describedBy}
          value={pendingPriority ?? todo.priority}
          onChange={(priority) => {
            setPendingPriority(priority)
            change('priority', { priority })
          }}
        />
        <ProjectSelect
          projects={projects}
          describedBy={describedBy}
          value={pendingProject === undefined ? todo.projectId : pendingProject}
          onChange={(projectId) => {
            setPendingProject(projectId)
            change('project', { projectId })
          }}
        />
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          data-action="rename"
          aria-describedby={describedBy}
          title="Rename (or double-click the title)"
          onClick={() => {
            if (busy.current) return
            setError(null)
            setEditing(true)
          }}
        >
          Rename
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          data-action="delete"
          aria-describedby={describedBy}
          onClick={() => run({ action: 'delete' })}
        >
          Delete
        </button>
      </div>
      {error && (
        <p className="field__error todo__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </li>
  )
}

/**
 * Low, Normal or High. In a list row it saves as soon as it changes.
 */
export function PrioritySelect(props: {
  label: string
  action?: string
  describedBy?: string
  value: Priority
  disabled?: boolean
  onChange: (priority: Priority) => void
}) {
  return (
    <select
      className={`field__input select priority priority--${props.value}`}
      aria-label={props.label}
      data-action={props.action}
      aria-describedby={props.describedBy}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value as Priority)}
    >
      {PRIORITIES.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  )
}

/**
 * Which project the todo is in; changing it moves the todo at once.
 */
function ProjectSelect(props: {
  projects: Data.Project[]
  describedBy?: string
  value: number | null
  onChange: (projectId: number | null) => void
}) {
  return (
    <select
      className="field__input select project-select"
      aria-label="Project"
      data-action="project"
      aria-describedby={props.describedBy}
      value={props.value ?? ''}
      onChange={(event) => props.onChange(event.target.value ? Number(event.target.value) : null)}
    >
      <option value="">No project</option>
      {props.projects.map((project) => (
        <option key={project.id} value={project.id}>
          {project.title}
        </option>
      ))}
    </select>
  )
}

/**
 * Who added the todo and who last changed it, each only when known: todos
 * from before accounts show neither.
 */
function People({ todo }: { todo: Data.Todo }) {
  if (!todo.createdBy && !todo.lastChangedBy) return null
  return (
    <span className="todo__people">
      {todo.createdBy && <span>Added by {todo.createdBy.email}</span>}
      {todo.lastChangedBy && <span>Last changed by {todo.lastChangedBy.email}</span>}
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
 * editor closes, focus returns to the todo's Rename button (or, if someone
 * deleted the todo, to a neighbour's, else "New todo title"); when a save
 * doesn't go through, focus goes to the title field, which the message is
 * tied to (change 05).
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
    <form className="todo-rename" onSubmit={submit} noValidate>
      <div className="field todo-rename__field">
        <input
          id={inputId}
          ref={field}
          className="field__input"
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
          <span className="field__error" id={messageId} role="alert">
            {message}
            {theirs && (
              <>
                {' '}
                Their title: <q className="todo-rename__theirs">{theirs.title}</q>
              </>
            )}
          </span>
        )}
      </div>
      <div className="todo__actions">
        {theirs ? (
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={saving || blank}
            onClick={() => {
              setTheirs(null)
              save()
            }}
          >
            Save mine anyway
          </button>
        ) : failure?.retry ? (
          <button type="button" className="btn btn--primary btn--sm" onClick={save}>
            Retry
          </button>
        ) : (
          <button type="submit" className="btn btn--primary btn--sm" disabled={blank || gone}>
            Save
          </button>
        )}
        <button type="button" className="btn btn--secondary btn--sm" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
