import Page from '~/components/page'
import { type Data } from '@generated/data'
import { router } from '@inertiajs/react'
import { useEffect, useState } from 'react'
import { Link } from '@adonisjs/inertia/react'
import SharedListLayout from '~/layouts/shared_list'
import { FeedbackProvider, FeedbackStatus } from '~/lib/feedback'
import { TodoItem } from '~/components/todos/todo_item'
import { NewTodoForm } from '~/components/todos/new_todo_form'
import {
  type Filter,
  NewProjectForm,
  ProjectActions,
  type ProjectView,
  ProjectsNav,
  viewQuery,
} from '~/components/todos/projects'

type Counts = Record<Filter, number>

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
]

/**
 * Whether the list on screen is current. The first render already carries
 * the list (Inertia sends it with the page), so loading only happens when
 * the page fetches it again: choosing a filter or project, or refreshing
 * after a change. Those go through Inertia's router, whose events drive
 * this. A server error during such a load swaps in the error page instead.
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

function emptyMessage(filter: Filter, project: ProjectView) {
  if (filter === 'all') return project === 'all' ? 'No todos yet.' : 'No todos here yet.'
  return `No ${filter} todos.`
}

export default function TodosIndex({
  filter,
  project,
  projects,
  todos,
  counts,
  titlesToFix,
}: {
  filter: Filter
  project: ProjectView
  projects: Data.Project[]
  todos: Data.Todo[]
  counts: Counts
  titlesToFix: Data.Todo[]
}) {
  const listState = useListState()
  const current = typeof project === 'number' ? projects.find(({ id }) => id === project) : null

  return (
    <Page title="Todos">
      <FeedbackProvider>
        {titlesToFix.length > 0 && (
          <section className="titles-to-fix" aria-labelledby="titles-to-fix-heading">
            <h2 id="titles-to-fix-heading" className="titles-to-fix__title">
              Titles to fix
            </h2>
            <p className="titles-to-fix__hint">
              These titles were saved before the title rules. Rename them to fix them.
            </p>
            <ul className="todo-list" aria-label="Titles to fix">
              {titlesToFix.map((todo) => (
                <TodoItem key={todo.id} todo={todo} projects={projects} list="Titles to fix" />
              ))}
            </ul>
          </section>
        )}

        <div className="projects">
          <ProjectsNav projects={projects} project={project} filter={filter} />
          <NewProjectForm />
        </div>

        {current && <ProjectActions key={current.id} project={current} filter={filter} />}

        <NewTodoForm projectId={current ? current.id : null} />
        <FeedbackStatus />

        <nav className="todo-filters" aria-label="Filter todos">
          {FILTERS.map(({ value, label }) => (
            <Link
              key={value}
              route="home"
              qs={viewQuery(project, value)}
              className="todo-filters__item"
              aria-current={filter === value ? 'page' : undefined}
              preserveScroll
            >
              {label} <span className="todo-filters__count">{counts[value]}</span>
            </Link>
          ))}
        </nav>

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
          listState === 'ready' && <p className="todo-empty">{emptyMessage(filter, project)}</p>
        ) : (
          <ul className="todo-list" aria-label="Todos">
            {todos.map((todo) => (
              <TodoItem key={todo.id} todo={todo} projects={projects} list="Todos" />
            ))}
          </ul>
        )}
      </FeedbackProvider>
    </Page>
  )
}

TodosIndex.layout = [SharedListLayout]
