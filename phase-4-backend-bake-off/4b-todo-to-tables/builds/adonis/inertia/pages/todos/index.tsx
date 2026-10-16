import { type Data } from '@generated/data'
import { Head, router } from '@inertiajs/react'
import { ChevronDown } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link } from '@adonisjs/inertia/react'
import AppShell from '~/layouts/app_shell'
import { cn } from '~/lib/utils'
import { NEW_TODO_FIELD, focusFirst } from '~/lib/focus'
import { FeedbackStatus, useFeedback } from '~/lib/feedback'
import { type Shell, destinations, moveTasks } from '~/lib/shell'
import { TodoItem } from '~/components/todos/todo_item'
import { NewTodoForm } from '~/components/todos/new_todo_form'
import { type Filter, ProjectHeader } from '~/components/todos/projects'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'

type Counts = Record<Filter, number>

type View = { kind: 'mine' } | { kind: 'all' } | { kind: 'project'; project: Data.Project }

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
]

/**
 * Whether the list on screen is current. The first render already carries
 * the list (Inertia sends it with the page), so loading only happens when
 * the page fetches it again: choosing a filter or view, or refreshing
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

function emptyMessage(filter: Filter, view: View) {
  if (filter === 'all') return view.kind === 'project' ? 'No todos here yet.' : 'No todos yet.'
  return `No ${filter} todos.`
}

const TITLES: Record<View['kind'], string> = {
  mine: 'My tasks',
  all: 'All tasks',
  project: 'Project',
}
const SUBTITLES: Record<View['kind'], string> = {
  mine: 'Personal tasks, not in a project',
  all: 'Everything, across My tasks and every project',
  project: 'Project',
}

/**
 * My tasks, All tasks and one project (change 06). From the top of the
 * body (under the starred tabs, which the shell draws): the view's title
 * with its All, Open and Done filters and their counts, the add box and
 * the status line, titles to fix (change 04), the selection bar while tasks
 * are selected, and the list.
 */
export default function TodosIndex({
  view,
  filter,
  projects,
  starred,
  todos,
  counts,
  titlesToFix,
}: {
  view: View
  filter: Filter
  projects: Shell['projects']
  starred: Shell['starred']
  openCounts: Shell['openCounts']
  todos: Data.Todo[]
  counts: Counts
  titlesToFix: Data.Todo[]
}) {
  const listState = useListState()
  const project = view.kind === 'project' ? view.project : null
  const title = project ? project.title : TITLES[view.kind]
  /**
   * A new view starts with nothing selected.
   */
  const viewKey = project ? `project-${project.id}` : view.kind

  const filters = <Filters view={view} filter={filter} counts={counts} />

  return (
    <>
      <Head title={title} />
      {project ? (
        <ProjectHeader project={project} starred={starred.includes(project.id)}>
          <div className="basis-full">{filters}</div>
        </ProjectHeader>
      ) : (
        <div className="mb-4 flex flex-wrap items-baseline gap-x-2 gap-y-2">
          <h1
            id="view-title"
            tabIndex={-1}
            className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]"
          >
            {title}
          </h1>
          <p className="text-sm text-muted-foreground">{SUBTITLES[view.kind]}</p>
          <div className="basis-full">{filters}</div>
        </div>
      )}

      <NewTodoForm projectId={project ? project.id : null} />
      <FeedbackStatus />

      {titlesToFix.length > 0 && (
        <section
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40"
          aria-labelledby="titles-to-fix-heading"
        >
          <h2 id="titles-to-fix-heading" className="text-sm font-semibold">
            Titles to fix
          </h2>
          <p className="mb-2 text-sm text-muted-foreground">
            These titles were saved before the title rules. Rename them to fix them.
          </p>
          <ul
            className="overflow-hidden rounded-md border bg-background"
            aria-label="Titles to fix"
          >
            {titlesToFix.map((todo) => (
              <TodoItem key={todo.id} todo={todo} projects={projects} list="Titles to fix" />
            ))}
          </ul>
        </section>
      )}

      {listState === 'loading' && (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          Loading…
        </p>
      )}
      {listState === 'failed' && (
        <p className="mt-3 text-sm text-destructive" role="alert">
          Couldn&apos;t load the list. Check your connection and try again.
        </p>
      )}

      <TaskList
        key={viewKey}
        todos={todos}
        projects={projects}
        showWhere={view.kind === 'all'}
        empty={listState === 'ready' ? emptyMessage(filter, view) : null}
      />
    </>
  )
}

TodosIndex.layout = [AppShell]

/**
 * All, Open and Done with their counts, for this view.
 */
function Filters({ view, filter, counts }: { view: View; filter: Filter; counts: Counts }) {
  return (
    <nav aria-label="Filter todos" className="flex flex-wrap gap-1.5">
      {FILTERS.map(({ value, label }) => {
        const current = filter === value
        const className = cn(
          'rounded-full border px-3 py-1 text-xs transition-colors',
          current
            ? 'border-primary bg-primary text-primary-foreground'
            : 'bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
        )
        const content = (
          <>
            {label} <span className="tabular-nums">{counts[value]}</span>
          </>
        )
        const qs = value === 'all' ? {} : { filter: value }
        const common = {
          'className': className,
          'aria-current': current ? ('page' as const) : undefined,
          'preserveScroll': true,
        }
        if (view.kind === 'project') {
          return (
            <Link
              key={value}
              route="project_page"
              routeParams={{ id: view.project.id }}
              qs={qs}
              {...common}
            >
              {content}
            </Link>
          )
        }
        return (
          <Link key={value} route={view.kind === 'all' ? 'all_tasks' : 'home'} qs={qs} {...common}>
            {content}
          </Link>
        )
      })}
    </nav>
  )
}

/**
 * The list, with selecting several tasks and moving them together.
 */
function TaskList({
  todos,
  projects,
  showWhere,
  empty,
}: {
  todos: Data.Todo[]
  projects: Data.Project[]
  showWhere: boolean
  empty: string | null
}) {
  const [selected, setSelected] = useState<number[]>([])
  /**
   * Only tasks still in the list count as selected.
   */
  const chosen = selected.filter((id) => todos.some((todo) => todo.id === id))

  if (todos.length === 0) {
    return empty ? <p className="mt-6 text-sm text-muted-foreground">{empty}</p> : null
  }

  return (
    <div className="mt-4">
      {chosen.length > 0 && (
        <SelectionBar
          todos={todos.filter((todo) => chosen.includes(todo.id))}
          projects={projects}
          onClear={() => {
            setSelected([])
            focusFirst([NEW_TODO_FIELD])
          }}
        />
      )}
      <ul className="overflow-hidden rounded-lg border" aria-label="Todos">
        {todos.map((todo) => (
          <TodoItem
            key={todo.id}
            todo={todo}
            projects={projects}
            list="Todos"
            showWhere={showWhere}
            selected={chosen.includes(todo.id)}
            selecting={chosen.length > 0}
            onSelect={(on) =>
              setSelected((ids) => (on ? [...ids, todo.id] : ids.filter((id) => id !== todo.id)))
            }
          />
        ))}
      </ul>
    </div>
  )
}

/**
 * "<n> selected", "Move selected to" (My tasks or a project) and "Clear".
 * The move is one request: all move or none. Afterwards the selection is
 * cleared and focus is in "New todo title".
 */
function SelectionBar({
  todos,
  projects,
  onClear,
}: {
  todos: Data.Todo[]
  projects: Data.Project[]
  onClear: () => void
}): ReactNode {
  const feedback = useFeedback()
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-drop-foreground/40 bg-drop px-3 py-2 text-sm text-drop-foreground animate-in fade-in slide-in-from-top-1 duration-150">
      <span>{todos.length} selected</span>
      <div className="ml-auto flex gap-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              Move selected to
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
            {destinations(projects).map((destination) => (
              <DropdownMenuItem
                key={destination.id ?? 'mine'}
                onSelect={async () => {
                  const moved = await moveTasks(
                    todos.map((todo) => todo.id),
                    todos.map((todo) => todo.title),
                    destination,
                    feedback
                  )
                  if (moved) onClear()
                  else focusFirst([NEW_TODO_FIELD])
                }}
              >
                {destination.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
    </div>
  )
}
