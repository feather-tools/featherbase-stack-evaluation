import Todo from '#models/todo'
import Project from '#models/project'
import type User from '#models/user'
import ProjectTransformer from '#transformers/project_transformer'

/**
 * What the app shell (change 06) needs on every page, as three page props
 * that are loaded when asked for (so a partial reload can ask for them):
 * every project with its counts (the sidebar and the Projects page), my
 * starred projects' ids in the order I starred them (the tabs), and the
 * open counts of My tasks and All tasks.
 */
export function shellProps(user: User) {
  return {
    projects: async () => ProjectTransformer.transform(await Project.listWithCounts()),
    starred: async () => {
      const starred = await Project.starredBy(user.id)
      return starred.map((project) => project.id)
    },
    openCounts: async () => {
      const [mine, all] = await Promise.all([
        Todo.counts({ kind: 'none' }),
        Todo.counts({ kind: 'all' }),
      ])
      return { mine: mine.open, all: all.open }
    },
  }
}
