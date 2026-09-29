import { client } from '~/client'
import { type Data } from '@generated/data'
import { router } from '@inertiajs/react'
import { reloadList } from '~/lib/list'
import { Link } from '@adonisjs/inertia/react'
import { type FormEvent, useState } from 'react'
import { describe, isRetryable, statusOf } from '~/lib/api_errors'

export type Filter = 'all' | 'open' | 'done'

/**
 * Which todos the page shows: every todo, those without a project, or one
 * project's.
 */
export type ProjectView = 'all' | 'none' | number

/**
 * The query string for a view and filter, leaving out the defaults.
 */
export function viewQuery(project: ProjectView, filter: Filter) {
  return {
    ...(project === 'all' ? {} : { project: String(project) }),
    ...(filter === 'all' ? {} : { filter }),
  }
}

/**
 * Choosing which todos to see: all, those without a project, or one
 * project's. The filter (All, Open, Done) is kept.
 */
export function ProjectsNav({
  projects,
  project,
  filter,
}: {
  projects: Data.Project[]
  project: ProjectView
  filter: Filter
}) {
  const views: { view: ProjectView; label: string; count?: number }[] = [
    { view: 'all', label: 'All todos' },
    { view: 'none', label: 'No project' },
    ...projects.map((each) => ({ view: each.id, label: each.title, count: each.todoCount })),
  ]

  return (
    <nav className="projects-nav" aria-label="Projects">
      {views.map(({ view, label, count }) => (
        <Link
          key={String(view)}
          route="home"
          qs={viewQuery(view, filter)}
          className="projects-nav__item"
          aria-current={project === view ? 'page' : undefined}
          preserveScroll
        >
          {label}
          {count !== undefined && <span className="todo-filters__count"> {count}</span>}
        </Link>
      ))}
    </nav>
  )
}

type Failure = { message: string; retry: boolean }

/**
 * A project title form: creating ("New project title", "Create project") or
 * renaming ("Project title", "Save" and "Cancel"). Failures keep the text;
 * ones worth retrying offer Retry.
 */
function ProjectTitleForm({
  initial,
  fieldLabel,
  submitLabel,
  save,
  onCancel,
  idPrefix,
}: {
  initial: string
  fieldLabel: string
  submitLabel: string
  save: (title: string) => Promise<unknown>
  onCancel?: () => void
  idPrefix: string
}) {
  const [title, setTitle] = useState(initial)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [saving, setSaving] = useState(false)
  const blank = title.trim() === ''
  const errorId = `${idPrefix}-error`

  async function send() {
    if (saving || blank) return
    setSaving(true)
    try {
      await save(title)
      setTitle(initial)
      setFailure(null)
    } catch (error) {
      setFailure({ message: describe(error), retry: isRetryable(error) })
    } finally {
      setSaving(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    send()
  }

  return (
    <form className="project-form" onSubmit={submit} noValidate>
      <div className="field project-form__field">
        <label className={onCancel ? 'sr-only' : 'field__label'} htmlFor={`${idPrefix}-title`}>
          {fieldLabel}
        </label>
        <input
          id={`${idPrefix}-title`}
          className="field__input"
          value={title}
          autoFocus={Boolean(onCancel)}
          autoComplete="off"
          onChange={(event) => {
            setTitle(event.target.value)
            setFailure(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && onCancel) onCancel()
          }}
          aria-invalid={failure ? 'true' : 'false'}
          aria-describedby={failure ? errorId : undefined}
        />
        {failure && (
          <span className="field__error" id={errorId} role="alert">
            {failure.message}
          </span>
        )}
      </div>
      {failure?.retry ? (
        <button type="button" className="btn btn--primary btn--sm" disabled={saving} onClick={send}>
          Retry
        </button>
      ) : (
        <button type="submit" className="btn btn--primary btn--sm" disabled={saving || blank}>
          {submitLabel}
        </button>
      )}
      {onCancel && (
        <button type="button" className="btn btn--secondary btn--sm" onClick={onCancel}>
          Cancel
        </button>
      )}
    </form>
  )
}

export function NewProjectForm() {
  return (
    <ProjectTitleForm
      idPrefix="new-project"
      initial=""
      fieldLabel="New project title"
      submitLabel="Create project"
      save={async (title) => {
        await client.request('projects.store', { body: { title } })
        await reloadList()
      }}
    />
  )
}

/**
 * Renaming and deleting the project being viewed. A project that still has
 * todos can't be deleted; the server says why, and nothing changes.
 */
export function ProjectActions({ project, filter }: { project: Data.Project; filter: Filter }) {
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function destroy() {
    setDeleting(true)
    setError(null)
    try {
      await client.request('projects.destroy', { params: { id: project.id } })
      router.visit('/', { data: viewQuery('all', filter) })
    } catch (failure) {
      if (statusOf(failure) === 404) router.visit('/', { data: viewQuery('all', filter) })
      else setError(describe(failure))
      setDeleting(false)
    }
  }

  if (renaming) {
    return (
      <ProjectTitleForm
        key={project.id}
        idPrefix={`project-${project.id}`}
        initial={project.title}
        fieldLabel="Project title"
        submitLabel="Save"
        onCancel={() => setRenaming(false)}
        save={async (title) => {
          await client.request('projects.update', { params: { id: project.id }, body: { title } })
          await reloadList()
          setRenaming(false)
        }}
      />
    )
  }

  return (
    <div className="project-actions">
      <h2 className="project-actions__title">{project.title}</h2>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        onClick={() => {
          setError(null)
          setRenaming(true)
        }}
      >
        Rename project
      </button>
      <button
        type="button"
        className="btn btn--ghost btn--sm"
        disabled={deleting}
        onClick={destroy}
      >
        Delete project
      </button>
      {error && (
        <p className="field__error project-actions__error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
