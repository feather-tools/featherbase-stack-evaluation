import Page from '~/components/page'
import { client } from '~/client'
import { type Data } from '@generated/data'
import { router } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import { type FormEvent, useEffect, useState } from 'react'
import { describe } from '~/lib/api_errors'
import SharedListLayout from '~/layouts/shared_list'

type Filter = 'all' | 'open' | 'done'
type Counts = Record<Filter, number>

type Priority = Data.Todo['priority']

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
]

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
]

/**
 * After any change, reload only the list and the counts from the server,
 * so the current filter and its counts reflect what was saved.
 */
function reloadList() {
  return new Promise<void>((resolve) =>
    router.reload({ only: ['todos', 'counts'], onFinish: () => resolve() })
  )
}

/**
 * Whether the list on screen is current. The first render already carries
 * the list (Inertia sends it with the page), so loading only happens when
 * the page fetches it again: choosing a filter, or refreshing after a
 * change. Those go through Inertia's router, whose events drive this.
 * A server error during such a load swaps in the error page instead.
 */
type ListState = 'ready' | 'loading' | 'failed'

function useListState(): ListState {
  const [state, setState] = useState<ListState>('ready')

  useEffect(() => {
    const stop = [
      router.on('start', () => setState('loading')),
      router.on('success', () => setState('ready')),
      router.on('networkError', () => setState('failed')),
      router.on('httpException', () => setState('failed')),
      router.on('finish', () => setState((current) => (current === 'loading' ? 'ready' : current))),
    ]
    return () => stop.forEach((off) => off())
  }, [])

  return state
}

export default function TodosIndex({
  filter,
  todos,
  counts,
}: {
  filter: Filter
  todos: Data.Todo[]
  counts: Counts
}) {
  const [error, setError] = useState<string | null>(null)
  const listState = useListState()

  return (
    <Page title="Todos">
      <NewTodoForm />

      <nav className="todo-filters" aria-label="Filter todos">
        {FILTERS.map(({ value, label }) => (
          <Link
            key={value}
            route="home"
            qs={value === 'all' ? {} : { filter: value }}
            className="todo-filters__item"
            aria-current={filter === value ? 'page' : undefined}
            preserveScroll
          >
            {label} <span className="todo-filters__count">{counts[value]}</span>
          </Link>
        ))}
      </nav>

      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}

      {listState === 'loading' && (
        <p className="todo-status" role="status">
          Loading…
        </p>
      )}
      {listState === 'failed' && (
        <p className="field__error" role="alert">
          Couldn&apos;t load the list. Check your connection and try again.
        </p>
      )}

      {todos.length === 0 ? (
        listState === 'ready' && (
          <p className="todo-empty">{filter === 'all' ? 'No todos yet.' : `No ${filter} todos.`}</p>
        )
      ) : (
        <ul className="todo-list" aria-label="Todos">
          {todos.map((todo) => (
            <TodoItem key={todo.id} todo={todo} onError={setError} />
          ))}
        </ul>
      )}
    </Page>
  )
}

TodosIndex.layout = [SharedListLayout]

function NewTodoForm() {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /**
   * Add is unavailable while the field is empty or holds only spaces.
   */
  const blank = title.trim() === ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || blank) return

    setSaving(true)
    try {
      await client.request('todos.store', { body: { title, priority } })
      setTitle('')
      setPriority('normal')
      setError(null)
      await reloadList()
    } catch (failure) {
      setError(describe(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="todo-new" onSubmit={submit} noValidate>
      <div className="field todo-new__field">
        <label className="field__label" htmlFor="new-todo-title">
          New todo title
        </label>
        <input
          id="new-todo-title"
          className="field__input"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            setError(null)
          }}
          placeholder="What needs doing?"
          autoComplete="off"
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? 'new-todo-error' : undefined}
        />
        {error && (
          <span className="field__error" id="new-todo-error">
            {error}
          </span>
        )}
      </div>
      <PrioritySelect
        label="New todo priority"
        value={priority}
        disabled={saving}
        onChange={setPriority}
      />
      <button type="submit" className="btn btn--primary" disabled={saving || blank}>
        Add
      </button>
    </form>
  )
}

function TodoItem({ todo, onError }: { todo: Data.Todo; onError: (error: string | null) => void }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  /**
   * The checkbox shows the requested state while it is being saved, so a
   * click visibly toggles it; it falls back to the saved state afterwards.
   */
  const [pendingDone, setPendingDone] = useState<boolean | null>(null)
  const [pendingPriority, setPendingPriority] = useState<Priority | null>(null)

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    try {
      await action()
      onError(null)
      await reloadList()
    } catch (failure) {
      onError(describe(failure))
    } finally {
      setBusy(false)
      setPendingDone(null)
      setPendingPriority(null)
    }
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
          const done = event.target.checked
          setPendingDone(done)
          run(() => client.request('todos.update', { params: { id: todo.id }, body: { done } }))
        }}
      />
      {/*
        Double-clicking the title opens the editor, as in TodoMVC. Single clicks
        and drag-selecting stay free for copying. The Rename button is the
        keyboard and screen-reader way to do the same.
      */}
      <div className="todo__text">
        <span className="todo__title" onDoubleClick={() => !busy && setEditing(true)}>
          {todo.title}
        </span>
        <People todo={todo} />
      </div>
      <PrioritySelect
        label="Priority"
        value={pendingPriority ?? todo.priority}
        disabled={busy}
        onChange={(priority) => {
          setPendingPriority(priority)
          run(() => client.request('todos.update', { params: { id: todo.id }, body: { priority } }))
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
          onClick={() => run(() => client.request('todos.destroy', { params: { id: todo.id } }))}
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
function PrioritySelect(props: {
  label: string
  value: Priority
  disabled: boolean
  onChange: (priority: Priority) => void
}) {
  return (
    <select
      className={`field__input priority priority--${props.value}`}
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

/**
 * Renaming. Save (and Enter) are unavailable while the title is blank, so the
 * saved title can't be blanked. A title the server rejects keeps the editor
 * open with the typed text and the server's message. Cancel (or Escape)
 * closes the editor and shows the saved title.
 */
function RenameForm({ todo, onDone }: { todo: Data.Todo; onDone: () => void }) {
  const [title, setTitle] = useState(todo.title)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inputId = `todo-title-${todo.id}`
  const errorId = `todo-title-error-${todo.id}`

  /**
   * Save is unavailable while the title is empty or holds only spaces.
   */
  const blank = title.trim() === ''

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || blank) return

    setSaving(true)
    try {
      await client.request('todos.update', { params: { id: todo.id }, body: { title } })
      await reloadList()
      onDone()
    } catch (failure) {
      setError(describe(failure))
      setSaving(false)
    }
  }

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
            setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') onDone()
          }}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? errorId : undefined}
        />
        {error && (
          <span className="field__error" id={errorId}>
            {error}
          </span>
        )}
      </div>
      <div className="todo__actions">
        <button type="submit" className="btn btn--primary btn--sm" disabled={saving || blank}>
          Save
        </button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}
