import Project from '#models/project'
import type { HttpContext } from '@adonisjs/core/http'
import TodoTransformer from '#transformers/todo_transformer'
import ProjectTransformer from '#transformers/project_transformer'
import Todo, { TODO_FILTERS, type TodoFilter, projectScope } from '#models/todo'

/**
 * Renders the Todos page (/). The filter and the project live in the URL
 * (?project=3&filter=open, or project=none) so a reload or a shared link
 * keeps them; an unknown value shows all.
 */
export default class TodosPageController {
  async index({ request, inertia }: HttpContext) {
    const requested = request.input('filter')
    const filter: TodoFilter = TODO_FILTERS.includes(requested) ? requested : 'all'
    const projects = await Project.listWithCounts()

    const scope = projectScope(String(request.input('project', '')))
    const known = scope.kind !== 'project' || projects.some((project) => project.id === scope.id)
    const view = known ? scope : projectScope(undefined)

    return inertia.render('todos/index', {
      filter,
      project: view.kind === 'project' ? view.id : view.kind,
      projects: ProjectTransformer.transform(projects),
      todos: async () => TodoTransformer.transform(await Todo.list(filter, view)),
      counts: () => Todo.counts(view),
      titlesToFix: async () => TodoTransformer.transform(await Todo.titlesToFix()),
    })
  }
}
