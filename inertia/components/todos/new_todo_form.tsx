import { client } from '~/client'
import { useFeedback } from '~/lib/feedback'
import { type FormEvent, useRef, useState } from 'react'
import { describe, isRetryable } from '~/lib/api_errors'
import { newIdempotencyKey, reloadList } from '~/lib/list'
import { PRIORITIES, type Priority } from '~/components/todos/todo_item'
import { Input } from '~/components/ui/input'
import { Button } from '~/components/ui/button'
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select'

/**
 * Adding a todo. Add (and Enter) are unavailable while the title is blank.
 * A todo added while viewing a project goes into that project; in My tasks
 * and All tasks it has no project (change 06).
 *
 * Every draft has an idempotency key, sent with the add and again with any
 * retry, so an add whose reply was lost can be retried without adding the
 * todo twice (change 04). A failed add keeps the text and offers Retry.
 *
 * Focus stays in (or returns to) the title field after adding, retrying or
 * failing, so the next todo can be typed straight away (change 05). The
 * field stays editable while an add saves, and whatever is typed meanwhile
 * is kept when the reply arrives (see `leftAfterAdding`).
 */
export function NewTodoForm({ projectId }: { projectId: number | null }) {
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<Priority>('normal')
  const [error, setError] = useState<{ message: string; retry: boolean } | null>(null)
  const [saving, setSaving] = useState(false)
  const idempotencyKey = useRef(newIdempotencyKey())
  const field = useRef<HTMLInputElement>(null)
  const feedback = useFeedback()

  const blank = title.trim() === ''

  async function add() {
    if (saving || blank) return

    const sent = title
    setSaving(true)
    feedback.saving()
    try {
      await client.request('todos.store', {
        body: { title: sent, priority, projectId },
        headers: { 'Idempotency-Key': idempotencyKey.current },
      })
      idempotencyKey.current = newIdempotencyKey()
      setTitle((now) => leftAfterAdding(now, sent))
      setPriority('normal')
      setError(null)
      feedback.saved()
      await reloadList()
    } catch (failure) {
      /**
       * Text changed while the add was saving is a new todo, not a retry.
       */
      if (field.current && field.current.value !== sent) {
        idempotencyKey.current = newIdempotencyKey()
      }
      feedback.clear()
      setError({ message: describe(failure), retry: isRetryable(failure) })
    } finally {
      setSaving(false)
      field.current?.focus()
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    add()
  }

  return (
    <form className="flex flex-wrap items-start gap-2" onSubmit={submit} noValidate>
      <div className="min-w-0 flex-1 basis-56">
        <label className="sr-only" htmlFor="new-todo-title">
          New todo title
        </label>
        <Input
          id="new-todo-title"
          ref={field}
          value={title}
          onChange={(event) => {
            setTitle(event.target.value)
            /**
             * Changed text after a failure is a new todo, not a retry.
             */
            if (error) idempotencyKey.current = newIdempotencyKey()
            setError(null)
          }}
          placeholder="Add a task"
          autoComplete="off"
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? 'new-todo-error' : undefined}
        />
        {error && (
          <span className="mt-1 block text-sm text-destructive" id="new-todo-error" role="alert">
            {error.message}
          </span>
        )}
      </div>
      <NativeSelect
        aria-label="New todo priority"
        value={priority}
        disabled={saving}
        onChange={(event) => setPriority(event.target.value as Priority)}
      >
        {PRIORITIES.map(({ value, label }) => (
          <NativeSelectOption key={value} value={value}>
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {error?.retry ? (
        <Button type="button" onClick={add}>
          Retry
        </Button>
      ) : (
        <Button type="submit" disabled={saving || blank}>
          Add
        </Button>
      )}
    </form>
  )
}

/**
 * What stays in "New todo title" once the add of `sent` has succeeded, so
 * nothing typed while it was saving is erased: the field empties only if it
 * still holds exactly what was sent; text typed on after it (the field
 * still starting with what was sent) stays on its own; text that replaced
 * it stays as it is.
 */
export function leftAfterAdding(now: string, sent: string) {
  return now.startsWith(sent) ? now.slice(sent.length) : now
}
