import { Star, X } from 'lucide-react'
import { usePage } from '@inertiajs/react'
import { Link } from '@adonisjs/inertia/react'
import { cn } from '~/lib/utils'
import { focusFirst } from '~/lib/focus'
import { useFeedback } from '~/lib/feedback'
import { currentView, setStar, useShell } from '~/lib/shell'

export const VIEW_TITLE = '#view-title'

/**
 * My starred projects as tabs at the top of the body (change 06), in the
 * order I starred them. Each tab links to its project; its close button
 * ("Unstar <project>") unstars it, which changes nothing else. Afterwards
 * focus goes to the next tab's close button, else the previous one's, else
 * the view's title. The close button is 28 × 28 px, apart from the link
 * (WCAG 2.2 target size).
 */
export function StarredTabs() {
  const shell = useShell()
  const feedback = useFeedback()
  const view = currentView(usePage().url)
  const tabs = shell.starred
    .map((id) => shell.projects.find((project) => project.id === id))
    .filter((project) => project !== undefined)

  if (tabs.length === 0) return null

  return (
    <nav aria-label="Starred projects" className="mb-5 border-b">
      <ul className="-mb-px flex flex-wrap gap-1">
        {tabs.map((project, index) => {
          const current = view.kind === 'project' && view.id === project.id
          return (
            <li
              key={project.id}
              className={cn(
                'flex items-center rounded-t-md border border-b-0 border-transparent text-sm transition-colors',
                current
                  ? 'border-border bg-background font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              <Link
                route="project_page"
                routeParams={{ id: project.id }}
                aria-current={current ? 'page' : undefined}
                className="flex min-w-0 items-center gap-1.5 py-2 pr-1 pl-3 [overflow-wrap:anywhere]"
              >
                <Star className="size-3.5 fill-amber-500 text-amber-600" aria-hidden="true" />
                {project.title}
              </Link>
              <button
                type="button"
                className="mr-1 ml-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label={`Unstar ${project.title}`}
                data-tab-close={project.id}
                onClick={async () => {
                  const next = tabs[index + 1]
                  const previous = tabs[index - 1]
                  if (await setStar(project, false, feedback)) {
                    focusFirst([
                      next && `[data-tab-close="${next.id}"]`,
                      previous && `[data-tab-close="${previous.id}"]`,
                      VIEW_TITLE,
                    ])
                  }
                }}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
