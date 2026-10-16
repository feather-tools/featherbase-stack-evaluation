import { type DragEvent, type ReactElement, type ReactNode, cloneElement, useState } from 'react'
import { usePage } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import { Folder, Folders, ListChecks, ListTodo, User } from 'lucide-react'
import { cn } from '~/lib/utils'
import { useFeedback } from '~/lib/feedback'
import { StarButton } from '~/components/shell/star_button'
import { type Destination, currentView, moveTasks, useShell } from '~/lib/shell'

/**
 * The data a dragged task carries (change 06): its id and title.
 */
export const DRAG_TYPE = 'application/x-todo'

/**
 * The sidebar (change 06): the app name at its top, then My tasks, All
 * tasks and Projects, and every project with its star and number of open
 * tasks. Each link is named by its label alone; the count is its
 * description ("2 open"). My tasks and each project accept a dragged task
 * and move it there; the task's actions menu is the keyboard way to do the
 * same.
 */
export function SidebarContent() {
  const shell = useShell()
  const view = currentView(usePage().url)

  return (
    <div className="flex h-full flex-col">
      <Link
        route="home"
        className="flex h-14 shrink-0 items-center gap-2 border-b border-sidebar-border px-4 text-base font-semibold"
      >
        <ListChecks className="size-5" aria-hidden="true" />
        Todos
      </Link>
      <nav aria-label="Sidebar" className="flex-1 overflow-y-auto p-2 text-sm">
        <ul className="space-y-0.5">
          <Entry
            id="mine"
            link={
              <Link route="home" aria-current={view.kind === 'mine' ? 'page' : undefined}>
                <User aria-hidden="true" />
                My tasks
              </Link>
            }
            current={view.kind === 'mine'}
            count={shell.openCounts.mine}
            drop={{ id: null, title: 'My tasks' }}
          />
          <Entry
            id="all"
            link={
              <Link route="all_tasks" aria-current={view.kind === 'all' ? 'page' : undefined}>
                <ListTodo aria-hidden="true" />
                All tasks
              </Link>
            }
            current={view.kind === 'all'}
            count={shell.openCounts.all}
          />
          <li className="pt-3">
            <Link
              route="projects_page"
              aria-current={view.kind === 'projects' ? 'page' : undefined}
              className={cn(ENTRY, view.kind === 'projects' && CURRENT)}
            >
              <Folders aria-hidden="true" />
              Projects
            </Link>
          </li>
          {shell.projects.map((project) => {
            const current = view.kind === 'project' && view.id === project.id
            return (
              <Entry
                key={project.id}
                id={`project-${project.id}`}
                nested
                link={
                  <Link
                    route="project_page"
                    routeParams={{ id: project.id }}
                    aria-current={current ? 'page' : undefined}
                  >
                    <Folder aria-hidden="true" />
                    <span className="truncate">{project.title}</span>
                  </Link>
                }
                current={current}
                count={project.openCount}
                drop={{ id: project.id, title: project.title }}
                star={<StarButton project={project} starred={shell.starred.includes(project.id)} />}
              />
            )
          })}
        </ul>
      </nav>
    </div>
  )
}

const ENTRY =
  'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0'
const CURRENT = 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'

function Entry({
  id,
  link,
  current,
  count,
  drop,
  star,
  nested = false,
}: {
  id: string
  /** The entry's link; it gets the entry's classes and its count as description. */
  link: ReactElement<{ 'className'?: string; 'aria-describedby'?: string }>
  current: boolean
  count: number
  drop?: Destination
  star?: ReactNode
  nested?: boolean
}) {
  const feedback = useFeedback()
  const [over, setOver] = useState(false)
  const countId = `sidebar-count-${id}`

  const accepts = (event: DragEvent) =>
    Boolean(drop) && event.dataTransfer.types.includes(DRAG_TYPE)

  return (
    <li
      className={cn(
        'group/entry flex items-center gap-1 rounded-md border border-dashed border-transparent transition-colors',
        nested && 'pl-4',
        over && 'border-drop-foreground bg-drop text-drop-foreground'
      )}
      data-drop={drop ? String(drop.id ?? 'mine') : undefined}
      onDragOver={(event) => {
        if (!accepts(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false)
        if (!accepts(event) || !drop) return
        event.preventDefault()
        const task = JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as {
          id: number
          title: string
        }
        moveTasks([task.id], [task.title], drop, feedback)
      }}
    >
      {cloneElement(link, {
        'className': cn(ENTRY, current && CURRENT),
        'aria-describedby': countId,
      })}
      {star}
      <span
        id={countId}
        className="min-w-6 shrink-0 rounded-full bg-sidebar-accent px-1.5 text-center text-xs text-muted-foreground tabular-nums"
      >
        {count}
        <span className="sr-only"> open</span>
      </span>
    </li>
  )
}
