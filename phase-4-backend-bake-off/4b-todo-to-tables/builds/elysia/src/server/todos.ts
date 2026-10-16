import { and, desc, eq, inArray, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { TransactionRollbackError } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import { titleProblem, trimTitle } from '../shared/title'
import { authGuard } from './auth'
import { contract, Id, idParams, MAX_ID, Priority, RequestId, titleSchema, Version } from './contract'
import type { Db } from './db'
import { isForeignKeyViolation } from './errors'
import { todos, users } from './schema'

const doneSchema = t.Boolean({ error: 'Done must be true or false' })
const notAProjectId = 'Project must be a project id or null'
// The message goes on both: inside Nullable, Elysia reports the outer schema's.
const projectIdSchema = t.Nullable(Id({ error: notAProjectId }), {
	description: 'The project to put the todo in, or null for none',
	error: notAProjectId
})

const todoNotFound = { error: 'Todo not found' } as const
const noSuchProject = { error: "That project doesn't exist" } as const

const creator = alias(users, 'creator')
const changer = alias(users, 'changer')

export const todoRoutes = (db: Db) => {
	// A todo as the API shows it: who created and last changed it are null when
	// unknown, and titleProblem flags a title saved before the rules existed.
	const selectTodos = async (where?: SQL) => {
		const rows = await db
			.select({
				id: todos.id,
				title: todos.title,
				done: todos.done,
				priority: todos.priority,
				projectId: todos.projectId,
				version: todos.version,
				createdAt: todos.createdAt,
				createdBy: { id: creator.id, email: creator.email },
				updatedBy: { id: changer.id, email: changer.email }
			})
			.from(todos)
			.leftJoin(creator, eq(todos.createdById, creator.id))
			.leftJoin(changer, eq(todos.updatedById, changer.id))
			.where(where)
			.orderBy(desc(todos.createdAt), desc(todos.id))
		// A title that isn't text can only come from a bug: it is left for the
		// response contract to refuse, rather than crashing here first.
		return rows.map((todo) => ({
			...todo,
			titleProblem: typeof todo.title === 'string' ? titleProblem(todo.title) : null
		}))
	}
	const findTodo = async (id: number) => (await selectTodos(eq(todos.id, id)))[0]

	return new Elysia({ detail: { tags: ['Todos'] } })
		.use(contract)
		.use(authGuard(db))
		.get('/todos', () => selectTodos(), {
			auth: true,
			response: { 200: t.Array(t.Ref('Todo')), 401: 'Error', 500: 'Error', 503: 'Error' },
			detail: { summary: 'List todos, newest first' }
		})
		.post(
			'/todos',
			async ({ body, user, status }) => {
				try {
					const [added] = await db
						.insert(todos)
						.values({
							title: trimTitle(body.title),
							priority: body.priority,
							projectId: body.projectId ?? null,
							requestId: body.requestId,
							createdById: user.id,
							updatedById: user.id
						})
						.onConflictDoNothing({ target: todos.requestId })
						.returning({ id: todos.id })
					// Nothing inserted: this requestId was added before, so answer with that todo.
					const todo = added
						? await findTodo(added.id)
						: (await selectTodos(eq(todos.requestId, body.requestId!)))[0]
					return todo ? status(201, todo) : status(404, todoNotFound)
				} catch (error) {
					if (isForeignKeyViolation(error)) return status(422, noSuchProject)
					throw error
				}
			},
			{
				auth: true,
				// JSON only, as the contract says; Elysia would otherwise accept forms too.
				parse: 'json',
				body: t.Object({
					title: titleSchema('title', 'Title'),
					priority: t.Optional(Priority),
					projectId: t.Optional(projectIdSchema),
					requestId: t.Optional(RequestId)
				}),
				response: { 201: 'Todo', 404: 'Error', 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: {
					summary: 'Add a todo',
					description:
						'The title is trimmed. Priority defaults to normal, project to none. Send a requestId so a retry after a lost reply returns the same todo instead of adding another.'
				}
			}
		)
		.post(
			'/todos/move',
			async ({ body, user, status }) => {
				const ids = [...new Set(body.ids)]
				try {
					const moved = await db.transaction(async (tx) => {
						const updated = await tx
							.update(todos)
							.set({ projectId: body.projectId, version: sql`${todos.version} + 1`, updatedAt: new Date(), updatedById: user.id })
							.where(inArray(todos.id, ids))
							.returning({ id: todos.id })
						// All or none: a todo that's gone undoes the whole move.
						if (updated.length !== ids.length) tx.rollback()
						return updated
					})
					return (await selectTodos(inArray(todos.id, moved.map(({ id }) => id))))
				} catch (error) {
					if (error instanceof TransactionRollbackError) return status(404, todoNotFound)
					if (isForeignKeyViolation(error)) return status(422, noSuchProject)
					throw error
				}
			},
			{
				auth: true,
				parse: 'json',
				body: t.Object({
					ids: t.Array(Id({ error: `Todo ids must be whole numbers from 1 to ${MAX_ID}` }), {
						minItems: 1,
						maxItems: 1000,
						error: 'Ids must be a list of 1 to 1000 todo ids'
					}),
					projectId: projectIdSchema
				}),
				response: { 200: t.Array(t.Ref('Todo')), 400: 'Error', 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: {
					summary: 'Move several todos',
					description:
						'Puts every todo in `ids` into the project, or in none when `projectId` is null. All move or none do: 404 if any of them no longer exists.'
				}
			}
		)
		.patch(
			'/todos/:id',
			async ({ params: { id }, body, user, status }) => {
				if (body.title !== undefined && body.version === undefined) {
					return status(422, { error: 'Version is required when renaming' })
				}
				const changes = {
					...(body.title !== undefined && { title: trimTitle(body.title) }),
					...(body.done !== undefined && { done: body.done }),
					...(body.priority !== undefined && { priority: body.priority }),
					...(body.projectId !== undefined && { projectId: body.projectId })
				}
				try {
					const updated = await db
						.update(todos)
						.set({ ...changes, version: sql`${todos.version} + 1`, updatedAt: new Date(), updatedById: user.id })
						.where(and(eq(todos.id, id), body.version === undefined ? undefined : eq(todos.version, body.version)))
						.returning({ id: todos.id })
					if (updated.length) return (await findTodo(id))!
				} catch (error) {
					if (isForeignKeyViolation(error)) return status(422, noSuchProject)
					throw error
				}

				const current = await findTodo(id)
				if (!current) return status(404, todoNotFound)
				// Already as asked (say, a retry whose first reply was lost): that's success, not a conflict.
				const alreadyDone = Object.entries(changes).every(
					([field, value]) => current[field as keyof typeof changes] === value
				)
				if (alreadyDone) return current
				return status(409, { error: 'Someone else changed this todo', current })
			},
			{
				auth: true,
				parse: 'json',
				params: idParams('Todo'),
				body: t.Object({
					title: t.Optional(titleSchema('title', 'Title')),
					done: t.Optional(doneSchema),
					priority: t.Optional(Priority),
					projectId: t.Optional(projectIdSchema),
					version: t.Optional(
						Version({
							description: 'The version you started from. Required with title; optional otherwise, and checked if sent.',
							error: 'Version must be a whole number from 1'
						})
					)
				}),
				response: { 200: 'Todo', 404: 'Error', 409: 'Conflict', 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: {
					summary: 'Rename, complete, reprioritise or move a todo',
					description:
						'Send only the fields to change. If the todo changed since `version`, nothing is saved and the answer is 409 with the todo as it is now.'
				}
			}
		)
		.delete(
			'/todos/:id',
			async ({ params, status }) => {
				const deleted = await db.delete(todos).where(eq(todos.id, params.id)).returning({ id: todos.id })
				return deleted.length ? status(204, undefined) : status(404, todoNotFound)
			},
			{
				auth: true,
				params: idParams('Todo'),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error', 503: 'Error' },
				detail: { summary: 'Delete a todo' }
			}
		)
}
