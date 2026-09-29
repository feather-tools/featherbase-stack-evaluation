import { client } from '~/client'
import { type Data } from '@generated/data'
import { reloadList } from '~/lib/list'
import { type FormEvent, useRef, useState } from 'react'
import { codeOf, currentOf, describe, isRetryable, statusOf } from '~/lib/api_errors'

export type Priority = Data.Todo['priority']

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

/**
 * One todo: done, title (with who added and last changed it, and what's
 * wrong with its title if it predates the title rules), priority, project,
 * Rename and Delete. Failures of the one-click controls are reported through
 * `onError`; choosing again retries.
 */
export function TodoItem({
  todo,
  projects,
  onError,
}: {
  todo: Data.Todo
  projects: Data.Project[]
  onError: (error: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  /**
   * The checkbox and selects show the requested value while it is being
   * saved; they fall back to the saved value afterwards.
   */
  const [pendingDone, setPendingDone] = useState<boolean | null>(null)
  const [pendingPriority, setPendingPriority] = useState<Priority | null>(null)
  const [pendingProject, setPendingProject] = useState<number | null | undefined>(undefined)

  async function run(action: () => Promise<unknown>, { goneIsDone = false } = {}) {
    setBusy(true)
    try {
      await action()
      onError(null)
      await reloadList()
    } catch (failure) {
      if (goneIsDone && statusOf(failure) === 404) {
        onError(null)
        await reloadList()
      } else {
        onError(describe(failure))
      }
    } finally {
      setBusy(false)
      setPendingDone(null)
      setPendingPriority(null)
      setPendingProject(undefined)
    }
  }

  function change(body: { done?: boolean; priority?: Priority; projectId?: number | null }) {
    return run(() => client.request('todos.update', { params: { id: todo.id }, body }))
  }

  if (editing) {
    return (
      <li className="todo">
        <RenameForm todo={todo} onDone={() => setEditing(false)} />
      </li>
    )
  }

  return (
    <li className={todo.done ? 'todo todo--done' : 'todo'}>
      <input
        type="checkbox"
        className="todo__check"
        aria-label="Done"
        checked={pendingDone ?? todo.done}
        disabled={busy}
        onChange={(event) => {
          setPendingDone(event.target.checked)
          change({ done: event.target.checked })
        }}
      />
      <div className="todo__text">
        {/*
          Double-clicking the title opens the editor, as in TodoMVC. Single clicks
          and drag-selecting stay free for copying. The Rename button is the
          keyboard and screen-reader way to do the same.
        */}
        <span className="todo__title" onDoubleClick={() => !busy && setEditing(true)}>
          {todo.title}
        </span>
        {todo.titleProblem && <span className="todo__problem">{todo.titleProblem}</span>}
        <People todo={todo} />
      </div>
      <PrioritySelect
        label="Priority"
        value={pendingPriority ?? todo.priority}
        disabled={busy}
        onChange={(priority) => {
          setPendingPriority(priority)
          change({ priority })
        }}
      />
      <ProjectSelect
        projects={projects}
        value={pendingProject === undefined ? todo.projectId : pendingProject}
        disabled={busy}
        onChange={(projectId) => {
          setPendingProject(projectId)
          change({ projectId })
        }}
      />
      <div className="todo__actions">
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={busy}
          title="Rename (or double-click the title)"
          onClick={() => setEditing(true)}
        >
          Rename
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          disabled={busy}
          onClick={() =>
            run(() => client.request('todos.destroy', { params: { id: todo.id } }), {
              goneIsDone: true,
            })
          }
        >
          Delete
        </button>
      </div>
    </li>
  )
}

/**
 * Low, Normal or High. In a list row it saves as soon as it changes.
 */
export function PrioritySelect(props: {
  label: string
  value: Priority
  disabled: boolean
  onChange: (priority: Priority) => void
}) {
  return (
    <select
      className={`field__input select priority priority--${props.value}`}
      aria-label={props.label}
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
  value: number | null
  disabled: boolean
  onChange: (projectId: number | null) => void
}) {
  return (
    <select
      className="field__input select project-select"
      aria-label="Project"
      value={props.value ?? ''}
      disabled={props.disabled}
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
 * Cancel (or Escape) closes the editor and shows the saved title.
 */
function RenameForm({ todo, onDone }: { todo: Data.Todo; onDone: () => void }) {
  const [title, setTitle] = useState(todo.title)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [theirs, setTheirs] = useState<Data.Todo | null>(null)
  const [gone, setGone] = useState(false)
  const [saving, setSaving] = useState(false)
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
      return
    }
    if (statusOf(error) === 404) {
      setGone(true)
      return
    }
    setFailure({ message: describe(error), retry: isRetryable(error) })
  }

  async function finish() {
    await reloadList()
    onDone()
  }

  async function cancel() {
    onDone()
    if (theirs || gone) await reloadList()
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
          <button
            type="button"
            className="btn btn--primary btn--sm"
            disabled={saving}
            onClick={save}
          >
            Retry
          </button>
        ) : (
          <button
            type="submit"
            className="btn btn--primary btn--sm"
            disabled={saving || blank || gone}
          >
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
