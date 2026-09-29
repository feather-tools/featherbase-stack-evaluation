import Todo, { TODO_FILTERS, type TodoFilter, type ProjectScope } from '#models/todo'
import Project from '#models/project'
import { shellProps } from '#services/shell'
import type { HttpContext } from '@adonisjs/core/http'
import TodoTransformer from '#transformers/todo_transformer'
import ProjectTransformer from '#transformers/project_transformer'

/**
 * The list views (change 06): My tasks (`/`, todos without a project),
 * All tasks (`/all`) and one project (`/projects/:id`), each with the All,
 * Open and Done filters in the query string (`?filter=open`); an unknown
 * filter shows all. They share one page component and the app shell.
 */
export default class TodosPageController {
  async mine(ctx: HttpContext) {
    return this.#render(ctx, { kind: 'none' }, { kind: 'mine' })
  }

  async all(ctx: HttpContext) {
    return this.#render(ctx, { kind: 'all' }, { kind: 'all' })
  }

  async project(ctx: HttpContext) {
    /**
     * 404 for no such project (also for ids beyond the column's range).
     */
    await Project.findByIdOrFail(ctx.params.id)
    const project = await Project.findWithCounts(ctx.params.id)
    return this.#render(
      ctx,
      { kind: 'project', id: project.id },
      { kind: 'project', project: ProjectTransformer.transform(project) }
    )
  }

  #render(
    { auth, request, inertia }: HttpContext,
    scope: ProjectScope,
    view:
      | { kind: 'mine' }
      | { kind: 'all' }
      | { kind: 'project'; project: ReturnType<typeof ProjectTransformer.transform> }
  ) {
    const requested = request.input('filter')
    const filter: TodoFilter = TODO_FILTERS.includes(requested) ? requested : 'all'

    return inertia.render('todos/index', {
      view,
      filter,
      shell: () => shellProps(auth.getUserOrFail()),
      todos: async () => TodoTransformer.transform(await Todo.list(filter, scope)),
      counts: () => Todo.counts(scope),
      titlesToFix: async () => TodoTransformer.transform(await Todo.titlesToFix()),
    })
  }
}
