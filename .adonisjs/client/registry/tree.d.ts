/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  home: typeof routes['home']
  allTasks: typeof routes['all_tasks']
  projectsPage: typeof routes['projects_page']
  projectPage: typeof routes['project_page']
  newAccount: {
    create: typeof routes['new_account.create']
    store: typeof routes['new_account.store']
  }
  session: {
    create: typeof routes['session.create']
    store: typeof routes['session.store']
    destroy: typeof routes['session.destroy']
  }
  healthChecks: {
    live: typeof routes['health_checks.live']
    ready: typeof routes['health_checks.ready']
  }
  apiDocs: {
    show: typeof routes['api_docs.show']
  }
  todos: {
    index: typeof routes['todos.index']
    titlesToFix: typeof routes['todos.titles_to_fix']
    store: typeof routes['todos.store']
    move: typeof routes['todos.move']
    update: typeof routes['todos.update']
    destroy: typeof routes['todos.destroy']
  }
  projects: {
    index: typeof routes['projects.index']
    store: typeof routes['projects.store']
    update: typeof routes['projects.update']
    destroy: typeof routes['projects.destroy']
    starred: typeof routes['projects.starred']
    star: typeof routes['projects.star']
    unstar: typeof routes['projects.unstar']
  }
}
