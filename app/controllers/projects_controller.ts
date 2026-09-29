import db from '@adonisjs/lucid/services/db'
import Project from '#models/project'
import type { HttpContext } from '@adonisjs/core/http'
import { projectValidator } from '#validators/project'
import ProjectTransformer from '#transformers/project_transformer'
import ProjectNotEmptyException from '#exceptions/project_not_empty_exception'

/**
 * PostgreSQL's code for a foreign key violation.
 */
const FOREIGN_KEY_VIOLATION = '23503'

/**
 * The JSON API for projects (/api/projects). Projects are shared, like
 * todos, and need a signed-in session.
 */
export default class ProjectsController {
  async index({ serialize }: HttpContext) {
    return serialize(ProjectTransformer.transform(await Project.listWithCounts()))
  }

  async store({ request, response, serialize }: HttpContext) {
    const { title } = await request.validateUsing(projectValidator)
    const project = await Project.create({ title })

    response.status(201)
    return serialize(ProjectTransformer.transform(await withCount(project)))
  }

  async update({ params, request, serialize }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    const { title } = await request.validateUsing(projectValidator)

    project.title = title
    await project.save()

    return serialize(ProjectTransformer.transform(await withCount(project)))
  }

  /**
   * Refused (409) while the project has todos. The foreign key (ON DELETE
   * RESTRICT) also refuses if a todo is moved in at the same moment.
   */
  async destroy({ params, response }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    await withCount(project)
    if (Number(project.$extras.todos_count) > 0) throw new ProjectNotEmptyException(project.title)

    try {
      await db.transaction(async (trx) => {
        project.useTransaction(trx)
        await project.delete()
      })
    } catch (error) {
      if ((error as { code?: string }).code === FOREIGN_KEY_VIOLATION) {
        throw new ProjectNotEmptyException(project.title)
      }
      throw error
    }

    return response.noContent()
  }
}

/**
 * The project with its todo count loaded (as `$extras.todos_count`).
 */
async function withCount(project: Project) {
  await project.loadCount('todos')
  return project
}
