import Todo, { projectScope } from '#models/todo'
import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import type { HttpContext } from '@adonisjs/core/http'
import TodoTransformer from '#transformers/todo_transformer'
import EditConflictException from '#exceptions/edit_conflict_exception'
import { errors } from '@adonisjs/lucid'
import {
  createTodoValidator,
  listTodosValidator,
  moveTodosValidator,
  updateTodoValidator,
} from '#validators/todo'

/**
 * The Idempotency-Key header of an add: a UUID the client makes once per
 * todo it means to add, and sends again when it retries.
 */
const idempotencyKeyValidator = vine.create({
  idempotencyKey: vine.string().uuid().optional(),
})
idempotencyKeyValidator.messagesProvider = new SimpleMessagesProvider({
  'idempotencyKey.uuid': 'The Idempotency-Key header must be a UUID',
})

/**
 * The JSON API for todos (/api/todos). It is the only way todos are changed:
 * the Todos page calls it through Tuyau, and any HTTP client can call it too.
 * Every route needs a signed-in session (the auth middleware); each change
 * records who made it.
 */
export default class TodosController {
  /**
   * The todos one view shows (a filter, within all todos, one project, or
   * those without a project), newest first, plus how many todos each filter
   * holds in that view.
   */
  async index({ request, serialize }: HttpContext) {
    const { filter = 'all', project } = await request.validateUsing(listTodosValidator)
    const scope = projectScope(project)
    const [todos, counts] = await Promise.all([Todo.list(filter, scope), Todo.counts(scope)])

    return {
      ...(await serialize(TodoTransformer.transform(todos))),
      meta: { counts },
    }
  }

  /**
   * Todos whose stored titles break the title rules, to be fixed.
   */
  async titlesToFix({ serialize }: HttpContext) {
    return serialize(TodoTransformer.transform(await Todo.titlesToFix()))
  }

  /**
   * Add a todo: 201 with the new todo, or 200 with the todo an earlier add
   * with the same Idempotency-Key created.
   */
  async store({ auth, request, response, serialize }: HttpContext) {
    const { idempotencyKey } = await idempotencyKeyValidator.validate({
      idempotencyKey: request.header('idempotency-key'),
    })
    const {
      title,
      priority = 'normal',
      projectId = null,
    } = await request.validateUsing(createTodoValidator)

    const { todo, created } = await Todo.addOnce(
      { title, priority, projectId, userId: auth.getUserOrFail().id },
      idempotencyKey
    )

    response.status(created ? 201 : 200)
    return serialize(TodoTransformer.transform(await todo.withPeople()))
  }

  /**
   * Change a todo. With `version`, a todo someone else changed since is not
   * overwritten: 409 with the todo as it is now.
   */
  async update({ auth, params, request, serialize }: HttpContext) {
    await Todo.findByIdOrFail(params.id)
    const { version, ...changes } = await request.validateUsing(updateTodoValidator)

    const result = await Todo.change(params.id, changes, {
      userId: auth.getUserOrFail().id,
      version,
    })

    if (result.kind === 'missing') await Todo.findByIdOrFail(params.id)
    if (result.kind === 'conflict') {
      throw new EditConflictException(
        new TodoTransformer(await result.current.withPeople()).toObject()
      )
    }
    if (result.kind !== 'saved') throw new Error('unreachable')

    return serialize(TodoTransformer.transform(await result.todo.withPeople()))
  }

  /**
   * Moves several todos to a project, or to none (change 06). All or
   * nothing: if any id doesn't exist, none move (404).
   */
  async move({ auth, request, serialize }: HttpContext) {
    const { ids, projectId } = await request.validateUsing(moveTodosValidator)
    const moved = await Todo.moveMany(ids, projectId, auth.getUserOrFail().id)
    if (!moved) throw new errors.E_ROW_NOT_FOUND(Todo)
    return serialize(TodoTransformer.transform(moved))
  }

  async destroy({ params, response }: HttpContext) {
    const todo = await Todo.findByIdOrFail(params.id)
    await todo.delete()

    return response.noContent()
  }
}
