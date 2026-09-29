import { client } from '~/client'
import { type FormEvent, useRef, useState } from 'react'
import { describe, isRetryable } from '~/lib/api_errors'
import { newIdempotencyKey, reloadList } from '~/lib/list'
import { PrioritySelect, type Priority } from '~/components/todos/todo_item'

/**
 * Adding a todo. Add (and Enter) are unavailable while the title is blank.
 * A todo added while viewing a project goes into that project.
 *
 * Every draft has an idempotency key, sent with the add and again with any
 * retry, so an add whose reply was lost can be retried without adding the
 * todo twice (change 04). A failed add keeps the text and offers Retry.
 */
export function NewTodoForm({ projectId }: { projectId: number | null }) {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [error, setError] = useState<{ message: string; retry: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const idempotencyKey = useRef(newIdempotencyKey())

  const blank = title.trim() === ''

  async function add() {
    if (saving || blank) return

    setSaving(true)
    try {
      await client.request('todos.store', {
        body: { title, priority, projectId },
        headers: { 'Idempotency-Key': idempotencyKey.current },
      })
      idempotencyKey.current = newIdempotencyKey()
      setTitle('')
      setPriority('normal')
      setError(null)
      await reloadList()
    } catch (failure) {
      setError({ message: describe(failure), retry: isRetryable(failure) })
    } finally {
      setSaving(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    add()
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
            /**
             * Changed text after a failure is a new todo, not a retry.
             */
            if (error) idempotencyKey.current = newIdempotencyKey()
            setError(null)
          }}
          placeholder="What needs doing?"
          autoComplete="off"
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? 'new-todo-error' : undefined}
        />
        {error && (
          <span className="field__error" id="new-todo-error" role="alert">
            {error.message}
          </span>
        )}
      </div>
      <PrioritySelect
        label="New todo priority"
        value={priority}
        disabled={saving}
        onChange={setPriority}
      />
      {error?.retry ? (
        <button type="button" className="btn btn--primary" disabled={saving} onClick={add}>
          Retry
        </button>
      ) : (
        <button type="submit" className="btn btn--primary" disabled={saving || blank}>
          Add
        </button>
      )}
    </form>
  )
}
