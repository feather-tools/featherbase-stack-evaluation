import { and, asc, count, eq, type SQL, sql } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { trimTitle } from '../shared/title'
import { authGuard } from './auth'
import { contract, idParams, RequestId, titleSchema } from './contract'
import type { Db } from './db'
import { isForeignKeyViolation } from './errors'
import { projectStars, projects, todos } from './schema'

const projectNotFound = { error: 'Project not found' } as const
const stillHasTodos = { error: 'This project still has todos: move or delete them first' } as const

export const projectRoutes = (db: Db) => {
	// Projects as the API shows them to one person: with whether they starred each.
	const selectProjects = (userId: number, where?: SQL) =>
		db
			.select({
				id: projects.id,
				name: projects.name,
				createdAt: projects.createdAt,
				starred: sql<boolean>`${projectStars.userId} is not null`,
				// Stars made in the same instant are ordered by project, so tabs never swap places.
				tab: sql<number | null>`(select count(*)::int from ${projectStars} earlier
					where earlier.user_id = ${userId}
					and (earlier.created_at, earlier.project_id) <= (${projectStars.createdAt}, ${projectStars.projectId}))`.mapWith(
					(value: number | null) => (value === null || value === 0 ? null : Number(value))
				)
			})
			.from(projects)
			.leftJoin(projectStars, and(eq(projectStars.projectId, projects.id), eq(projectStars.userId, userId)))
			.where(where)
			.orderBy(asc(sql`lower(${projects.name})`), asc(projects.id))
	const findProject = async (userId: number, id: number) => (await selectProjects(userId, eq(projects.id, id)))[0]

	return new Elysia({ detail: { tags: ['Projects'] } })
		.use(contract)
		.use(authGuard(db))
		.get('/projects', ({ user }) => selectProjects(user.id), {
			auth: true,
			response: { 200: t.Array(t.Ref('Project')), 401: 'Error', 500: 'Error', 503: 'Error' },
			detail: { summary: 'List projects by name' }
		})
		.post(
			'/projects',
			async ({ body, user, status }) => {
				const [added] = await db
					.insert(projects)
					.values({ name: trimTitle(body.name), requestId: body.requestId })
					.onConflictDoNothing({ target: projects.requestId })
					.returning({ id: projects.id })
				// Nothing inserted: this requestId was added before, so answer with that project.
				const project = added
					? await findProject(user.id, added.id)
					: (await selectProjects(user.id, eq(projects.requestId, body.requestId!)))[0]
				return project ? status(201, project) : status(404, projectNotFound)
			},
			{
				auth: true,
				// JSON only, as the contract says; Elysia would otherwise accept forms too.
				parse: 'json',
				body: t.Object({ name: titleSchema('name', 'Project name'), requestId: t.Optional(RequestId) }),
				response: { 201: 'Project', 404: 'Error', 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Create a project', description: 'Names follow the same rules as todo titles.' }
			}
		)
		.patch(
			'/projects/:id',
			async ({ params, body, user, status }) => {
				const [renamed] = await db
					.update(projects)
					.set({ name: trimTitle(body.name) })
					.where(eq(projects.id, params.id))
					.returning({ id: projects.id })
				return renamed ? (await findProject(user.id, renamed.id))! : status(404, projectNotFound)
			},
			{
				auth: true,
				parse: 'json',
				params: idParams('Project'),
				body: t.Object({ name: titleSchema('name', 'Project name') }),
				response: { 200: 'Project', 404: 'Error', 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Rename a project' }
			}
		)
		.delete(
			'/projects/:id',
			async ({ params, status }) => {
				const [{ todoCount }] = await db.select({ todoCount: count() }).from(todos).where(eq(todos.projectId, params.id))
				if (todoCount) return status(409, stillHasTodos)
				try {
					const deleted = await db.delete(projects).where(eq(projects.id, params.id)).returning({ id: projects.id })
					return deleted.length ? status(204, undefined) : status(404, projectNotFound)
				} catch (error) {
					// A todo was put in it after the count: the foreign key refuses the delete.
					if (isForeignKeyViolation(error)) return status(409, stillHasTodos)
					throw error
				}
			},
			{
				auth: true,
				params: idParams('Project'),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 409: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Delete a project', description: 'Refused with 409 while the project still has todos.' }
			}
		)
		// Stars are the signed-in person's own. Both are idempotent, so a repeat changes nothing.
		.put(
			'/projects/:id/star',
			async ({ params, user, status }) => {
				try {
					await db.insert(projectStars).values({ userId: user.id, projectId: params.id }).onConflictDoNothing()
				} catch (error) {
					if (isForeignKeyViolation(error)) return status(404, projectNotFound)
					throw error
				}
				return status(204, undefined)
			},
			{
				auth: true,
				params: idParams('Project'),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Star a project', description: 'Only for you: it becomes one of your tabs.' }
			}
		)
		.delete(
			'/projects/:id/star',
			async ({ params, user, status }) => {
				if (!(await findProject(user.id, params.id))) return status(404, projectNotFound)
				await db.delete(projectStars).where(and(eq(projectStars.userId, user.id), eq(projectStars.projectId, params.id)))
				return status(204, undefined)
			},
			{
				auth: true,
				params: idParams('Project'),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Unstar a project', description: 'Removes your tab; the project is unchanged.' }
			}
		)
}
