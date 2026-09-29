import Todo, { TODO_FILTERS, type TodoFilter } from '#models/todo'
import type { HttpContext } from '@adonisjs/core/http'
import TodoTransformer from '#transformers/todo_transformer'

/**
 * Renders the Todos page (/). The filter lives in the URL (?filter=open) so
 * a reload or a shared link keeps it; an unknown value shows All.
 */
export default class TodosPageController {
  async index({ request, inertia }: HttpContext) {
    const requested = request.input('filter')
    const filter: TodoFilter = TODO_FILTERS.includes(requested) ? requested : 'all'

    return inertia.render('todos/index', {
      filter,
      todos: async () => TodoTransformer.transform(await Todo.list(filter)),
      counts: () => Todo.counts(),
    })
  }
}
