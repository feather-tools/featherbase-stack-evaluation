import Todo from '#models/todo'
import type { HttpContext } from '@adonisjs/core/http'
import TodoTransformer from '#transformers/todo_transformer'
import { createTodoValidator, listTodosValidator, updateTodoValidator } from '#validators/todo'

/**
 * The JSON API for todos (/api/todos). It is the only way todos are changed:
 * the Todos page calls it through Tuyau, and any HTTP client can call it too.
 */
export default class TodosController {
  /**
   * The todos one filter shows, newest first, plus how many todos each
   * filter holds.
   */
  async index({ request, serialize }: HttpContext) {
    const { filter = 'all' } = await request.validateUsing(listTodosValidator)
    const [todos, counts] = await Promise.all([Todo.list(filter), Todo.counts()])

    return {
      ...(await serialize(TodoTransformer.transform(todos))),
      meta: { counts },
    }
  }

  async store({ request, response, serialize }: HttpContext) {
    const { title } = await request.validateUsing(createTodoValidator)
    const todo = await Todo.create({ title, done: false })

    response.status(201)
    return serialize(TodoTransformer.transform(todo))
  }

  async update({ params, request, serialize }: HttpContext) {
    const todo = await Todo.findByIdOrFail(params.id)
    const changes = await request.validateUsing(updateTodoValidator)

    todo.merge(changes)
    await todo.save()

    return serialize(TodoTransformer.transform(todo))
  }

  async destroy({ params, response }: HttpContext) {
    const todo = await Todo.findByIdOrFail(params.id)
    await todo.delete()

    return response.noContent()
  }
}
