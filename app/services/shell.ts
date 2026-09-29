import Todo from '#models/todo'
import Project from '#models/project'
import type User from '#models/user'
import ProjectTransformer from '#transformers/project_transformer'

/**
 * What the app shell (change 06) needs on every page: every project with
 * its counts (the sidebar and the Projects page), my starred projects' ids
 * in the order I starred them (the tabs), and the open counts of My tasks
 * and All tasks. Pages reload it with the list after every change.
 */
export async function shellProps(user: User) {
  const [projects, starred, mine, all] = await Promise.all([
    Project.listWithCounts(),
    Project.starredBy(user.id),
    Todo.counts({ kind: 'none' }),
    Todo.counts({ kind: 'all' }),
  ])
  return {
    projects: ProjectTransformer.transform(projects),
    starred: starred.map((project) => project.id),
    openCounts: { mine: mine.open, all: all.open },
  }
}
