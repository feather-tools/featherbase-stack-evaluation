import { Head } from '@inertiajs/react'
import { ChevronRight, Folder } from 'lucide-react'
import { Link } from '@adonisjs/inertia/react'
import AppShell from '~/layouts/app_shell'
import { type Shell } from '~/lib/shell'
import { FeedbackStatus } from '~/lib/feedback'
import { StarButton } from '~/components/shell/star_button'
import { NewProjectDialog } from '~/components/todos/projects'

/**
 * The Projects page (change 06): every project with its open and done
 * counts and its star, and New project. Choosing a project shows its tasks.
 */
export default function ProjectsIndex({
  projects,
  starred,
}: {
  projects: Shell['projects']
  starred: Shell['starred']
  openCounts: Shell['openCounts']
}) {
  return (
    <>
      <Head title="Projects" />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1
          id="view-title"
          tabIndex={-1}
          className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]"
        >
          Projects
        </h1>
        <NewProjectDialog />
      </div>
      <FeedbackStatus />
      {projects.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No projects yet.</p>
      ) : (
        <ul className="mt-2 overflow-hidden rounded-lg border" aria-label="Projects">
          {projects.map((project) => (
            <li
              key={project.id}
              className="flex animate-row-in items-center gap-2 border-b px-3 py-2 transition-colors last:border-b-0 hover:bg-accent/40"
            >
              <StarButton project={project} starred={starred.includes(project.id)} />
              <Link
                route="project_page"
                routeParams={{ id: project.id }}
                className="flex min-w-0 flex-1 items-center gap-2 text-sm"
                aria-describedby={`project-counts-${project.id}`}
              >
                <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">{project.title}</span>
              </Link>
              <span
                id={`project-counts-${project.id}`}
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
              >
                {project.openCount} open · {project.doneCount} done
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

ProjectsIndex.layout = [AppShell]
