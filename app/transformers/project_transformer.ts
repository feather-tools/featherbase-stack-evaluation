import type Project from '#models/project'
import type { ProjectJson } from '#contract/schemas'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * A project as the API shows it (the contract's Project). The counts come
 * from the `withCounts` scope.
 */
export default class ProjectTransformer extends BaseTransformer<Project> {
  toObject(): ProjectJson {
    const project = this.resource
    return {
      id: project.id,
      title: project.title,
      todoCount: Number(project.$extras.todos_count ?? 0),
      openCount: Number(project.$extras.open_count ?? 0),
      doneCount: Number(project.$extras.done_count ?? 0),
      createdAt: project.createdAt.toISO()!,
      updatedAt: project.updatedAt.toISO()!,
    }
  }
}
