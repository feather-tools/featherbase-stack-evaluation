import { desc, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { Elysia, t } from 'elysia'
import { authGuard } from './auth'
import { contract, Priority } from './contract'
import type { Db } from './db'
import { todos, users } from './schema'

// Why a title was rejected. `found` is the request body: it is the only detail
// Elysia passes to a schema's error function in production.
const titleError = ({ found }: { found: unknown }) => {
	const title = typeof found === 'object' && found !== null && 'title' in found ? found.title : undefined
	if (title === undefined) return 'Title is required'
	if (typeof title !== 'string') return 'Title must be text'
	if (title.includes('\0')) return "Title can't be saved: it contains a character that isn't allowed"
	return "Title can't be blank"
}

// A title must contain something other than whitespace, and no NUL character
// (PostgreSQL text can't store one). It is trimmed before saving.
const titleSchema = t.String({ pattern: '^[^\\u0000]*[^\\s\\u0000][^\\u0000]*$', error: titleError })
const doneSchema = t.Boolean({ error: 'Done must be true or false' })

const todoNotFound = { error: 'Todo not found' } as const

const creator = alias(users, 'creator')
const changer = alias(users, 'changer')

export const todoRoutes = (db: Db) => {
	// A todo as the API shows it: who created and last changed it are null when unknown.
	const selectTodos = () =>
		db
			.select({
				id: todos.id,
				title: todos.title,
				done: todos.done,
				priority: todos.priority,
				createdAt: todos.createdAt,
				createdBy: { id: creator.id, email: creator.email },
				updatedBy: { id: changer.id, email: changer.email }
			})
			.from(todos)
			.leftJoin(creator, eq(todos.createdById, creator.id))
			.leftJoin(changer, eq(todos.updatedById, changer.id))
	const findTodo = async (id: number) => (await selectTodos().where(eq(todos.id, id)))[0]

	return new Elysia({ detail: { tags: ['Todos'] } })
		.use(contract)
		.use(authGuard(db))
		.get('/todos', () => selectTodos().orderBy(desc(todos.createdAt), desc(todos.id)), {
			auth: true,
			response: { 200: t.Array(t.Ref('Todo')), 401: 'Error', 500: 'Error' },
			detail: { summary: 'List todos, newest first' }
		})
		.post(
			'/todos',
			async ({ body, user, status }) => {
				const [{ id }] = await db
					.insert(todos)
					.values({
						title: body.title.trim(),
						priority: body.priority,
						createdById: user.id,
						updatedById: user.id
					})
					.returning({ id: todos.id })
				return status(201, (await findTodo(id))!)
			},
			{
				auth: true,
				// JSON only, as the contract says; Elysia would otherwise accept forms too.
				parse: 'json',
				body: t.Object({ title: titleSchema, priority: t.Optional(Priority) }),
				response: { 201: 'Todo', 400: 'Error', 401: 'Error', 422: 'Error', 500: 'Error' },
				detail: { summary: 'Add a todo', description: 'The title is trimmed. Priority defaults to normal.' }
			}
		)
		.patch(
			'/todos/:id',
			async ({ params, body, user, status }) => {
				const updated = await db
					.update(todos)
					.set({
						...(body.title !== undefined && { title: body.title.trim() }),
						...(body.done !== undefined && { done: body.done }),
						...(body.priority !== undefined && { priority: body.priority }),
						updatedAt: new Date(),
						updatedById: user.id
					})
					.where(eq(todos.id, params.id))
					.returning({ id: todos.id })
				if (!updated.length) return status(404, todoNotFound)
				return (await findTodo(params.id))!
			},
			{
				auth: true,
				params: t.Object({ id: t.Number() }),
				// JSON only, as the contract says; Elysia would otherwise accept forms too.
				parse: 'json',
				body: t.Object({
					title: t.Optional(titleSchema),
					done: t.Optional(doneSchema),
					priority: t.Optional(Priority)
				}),
				response: { 200: 'Todo', 400: 'Error', 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error' },
				detail: { summary: 'Rename, complete or reprioritise a todo', description: 'Send only the fields to change.' }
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
				params: t.Object({ id: t.Number() }),
				response: { 204: t.Void(), 401: 'Error', 404: 'Error', 422: 'Error', 500: 'Error' },
				detail: { summary: 'Delete a todo' }
			}
		)
}
