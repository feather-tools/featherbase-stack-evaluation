import type Project from '#models/project'
import type { ProjectJson } from '#contract/schemas'
import { BaseTransformer } from '@adonisjs/core/transformers'

/**
 * A project as the API shows it (the contract's Project). `todoCount` comes
 * from `withCount('todos')` when listed, or is passed in.
 */
export default class ProjectTransformer extends BaseTransformer<Project> {
  toObject(): ProjectJson {
    const project = this.resource
    return {
      id: project.id,
      title: project.title,
      todoCount: Number(project.$extras.todos_count ?? 0),
      createdAt: project.createdAt.toISO()!,
      updatedAt: project.updatedAt.toISO()!,
    }
  }
}
