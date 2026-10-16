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
    return serialize(ProjectTransformer.transform(await Project.findWithCounts(project.id)))
  }

  async update({ params, request, serialize }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    const { title } = await request.validateUsing(projectValidator)

    project.title = title
    await project.save()

    return serialize(ProjectTransformer.transform(await Project.findWithCounts(project.id)))
  }

  /**
   * Refused (409) while the project has todos. The foreign key (ON DELETE
   * RESTRICT) also refuses if a todo is moved in at the same moment.
   */
  async destroy({ params, response }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    await project.loadCount('todos')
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

  /**
   * My starred projects, in the order I starred them (change 06).
   */
  async starred({ auth, serialize }: HttpContext) {
    return serialize(ProjectTransformer.transform(await Project.starredBy(auth.getUserOrFail().id)))
  }

  /**
   * Star a project for me. Starring it again keeps the one star (and its
   * place among the tabs).
   */
  async star({ auth, params, response }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    await auth.getUserOrFail().related('starredProjects').sync([project.id], false)
    return response.noContent()
  }

  /**
   * Unstar a project for me; unstarring one I haven't starred is fine.
   */
  async unstar({ auth, params, response }: HttpContext) {
    const project = await Project.findByIdOrFail(params.id)
    await auth.getUserOrFail().related('starredProjects').detach([project.id])
    return response.noContent()
  }
}
