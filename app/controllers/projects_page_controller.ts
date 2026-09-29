import { shellProps } from '#services/shell'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * The Projects page (`/projects`, change 06): every project with its open
 * and done counts, its star, and New project. The projects come with the
 * shell.
 */
export default class ProjectsPageController {
  async index({ auth, inertia }: HttpContext) {
    return inertia.render('projects/index', {
      shell: () => shellProps(auth.getUserOrFail()),
    })
  }
}
