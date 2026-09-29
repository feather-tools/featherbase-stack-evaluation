import { asc, count, eq, sql } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { trimTitle } from '../shared/title'
import { authGuard } from './auth'
import { contract, RequestId, titleSchema } from './contract'
import type { Db } from './db'
import { isForeignKeyViolation } from './errors'
import { projects, todos } from './schema'

const projectNotFound = { error: 'Project not found' } as const
const stillHasTodos = { error: 'This project still has todos: move or delete them first' } as const
const publicColumns = { id: projects.id, name: projects.name, createdAt: projects.createdAt }

export const projectRoutes = (db: Db) =>
	new Elysia({ detail: { tags: ['Projects'] } })
		.use(contract)
		.use(authGuard(db))
		.get('/projects', () => db.select(publicColumns).from(projects).orderBy(asc(sql`lower(${projects.name})`), asc(projects.id)), {
			auth: true,
			response: { 200: t.Array(t.Ref('Project')), 401: 'Error', 500: 'Error', 503: 'Error' },
			detail: { summary: 'List projects by name' }
		})
		.post(
			'/projects',
			async ({ body, status }) => {
				const [added] = await db
					.insert(projects)
					.values({ name: trimTitle(body.name), requestId: body.requestId })
					.onConflictDoNothing({ target: projects.requestId })
					.returning(publicColumns)
				// Nothing inserted: this requestId was added before, so answer with that project.
				const project = added ?? (await db.select(publicColumns).from(projects).where(eq(projects.requestId, body.requestId!)))[0]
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
			async ({ params, body, status }) => {
				const [project] = await db
					.update(projects)
					.set({ name: trimTitle(body.name) })
					.where(eq(projects.id, params.id))
					.returning(publicColumns)
				return project ?? status(404, projectNotFound)
			},
			{
				auth: true,
				parse: 'json',
				params: t.Object({ id: t.Number() }),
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
				params: t.Object({ id: t.Number() }),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 409: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Delete a project', description: 'Refused with 409 while the project still has todos.' }
			}
		)
