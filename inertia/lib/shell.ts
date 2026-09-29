import { client } from '~/client'
import { type Data } from '@generated/data'
import { usePage } from '@inertiajs/react'
import { reloadList } from '~/lib/list'
import { describe } from '~/lib/api_errors'
import type { useFeedback } from '~/lib/feedback'

/**
 * The shell's data (change 06), sent with every app page: every project
 * with its counts, my starred projects' ids in the order I starred them,
 * and the open counts of My tasks and All tasks.
 */
export type Shell = {
  projects: Data.Project[]
  starred: number[]
  openCounts: { mine: number; all: number }
}

export function useShell() {
  const { projects, starred, openCounts } = usePage<Shell>().props
  return { projects, starred, openCounts }
}

/**
 * Where a task can be moved: My tasks (no project) or a project.
 */
export type Destination = { id: number | null; title: string }

export function destinations(projects: Data.Project[]): Destination[] {
  return [{ id: null, title: 'My tasks' }, ...projects.map(({ id, title }) => ({ id, title }))]
}

/**
 * Which view the page shows, from its URL.
 */
export type CurrentView =
  | { kind: 'mine' }
  | { kind: 'all' }
  | { kind: 'projects' }
  | { kind: 'project'; id: number }
  | { kind: 'other' }

export function currentView(url: string): CurrentView {
  const path = url.split('?')[0]
  if (path === '/') return { kind: 'mine' }
  if (path === '/all') return { kind: 'all' }
  if (path === '/projects') return { kind: 'projects' }
  const match = path.match(/^\/projects\/(\d+)$/)
  if (match) return { kind: 'project', id: Number(match[1]) }
  return { kind: 'other' }
}

type Feedback = ReturnType<typeof useFeedback>

/**
 * Moves tasks to a destination in one request (all or none), then reloads
 * the page's data. `titles` names the tasks for the status message. Answers
 * whether it worked; a failure is announced.
 */
export async function moveTasks(
  ids: number[],
  titles: string[],
  to: Destination,
  feedback: Feedback
) {
  feedback.saving()
  try {
    await client.request('todos.move', { body: { ids, projectId: to.id } })
    feedback.say(
      ids.length === 1
        ? `Moved "${titles[0]}" to ${to.title}`
        : `Moved ${ids.length} tasks to ${to.title}`
    )
    await reloadList()
    return true
  } catch (failure) {
    feedback.fail(`Not moved: ${describe(failure)}`)
    return false
  }
}

/**
 * Stars or unstars a project for me, then reloads the shell.
 */
export async function setStar(project: Data.Project, starred: boolean, feedback: Feedback) {
  try {
    if (starred) {
      await client.request('projects.star', { params: { id: project.id } })
    } else {
      await client.request('projects.unstar', { params: { id: project.id } })
    }
    await reloadList()
    return true
  } catch (failure) {
    feedback.fail(`${starred ? 'Not starred' : 'Not unstarred'}: ${describe(failure)}`)
    return false
  }
}
