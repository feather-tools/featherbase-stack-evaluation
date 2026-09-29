import { desc, eq } from 'drizzle-orm'
import { Elysia, t } from 'elysia'
import type { Db } from './db'
import { todos } from './schema'

// A title must contain something other than whitespace, and no NUL character
// (PostgreSQL text can't store one). It is trimmed before saving.
const title = t.String({
	pattern: '^[^\\u0000]*[^\\s\\u0000][^\\u0000]*$',
	// `found` is the request body; it is the only detail Elysia passes in production.
	error: ({ found }: { found: unknown }) =>
		typeof found === 'object' && found !== null && 'title' in found &&
		typeof found.title === 'string' && found.title.includes('\0')
			? "Title can't be saved: it contains a character that isn't allowed"
			: "Title can't be blank"
})

const columns = {
	id: todos.id,
	title: todos.title,
	done: todos.done,
	createdAt: todos.createdAt
}

const todoNotFound = { error: 'Todo not found' } as const

export const createApp = (db: Db) =>
	new Elysia({ prefix: '/api' })
		.onError(({ code, error, status }) => {
			switch (code) {
				case 'VALIDATION':
					return status(422, { error: error.customError ?? 'Invalid request' })
				case 'PARSE':
					return status(400, { error: 'Request body is not valid JSON' })
				case 'NOT_FOUND':
					return status(404, { error: 'Not found' })
				default:
					// Log the underlying cause, not the failed query and its parameters.
					console.error('Unhandled error:', error instanceof Error ? (error.cause ?? error).toString() : error)
					return status(500, { error: 'Something went wrong' })
			}
		})
		.get('/todos', () =>
			db.select(columns).from(todos).orderBy(desc(todos.createdAt), desc(todos.id))
		)
		.post(
			'/todos',
			async ({ body, status }) => {
				const [todo] = await db
					.insert(todos)
					.values({ title: body.title.trim() })
					.returning(columns)
				return status(201, todo)
			},
			{ body: t.Object({ title }) }
		)
		.patch(
			'/todos/:id',
			async ({ params, body, status }) => {
				const [todo] = await db
					.update(todos)
					.set({
						...(body.title !== undefined && { title: body.title.trim() }),
						...(body.done !== undefined && { done: body.done }),
						updatedAt: new Date()
					})
					.where(eq(todos.id, params.id))
					.returning(columns)
				return todo ?? status(404, todoNotFound)
			},
			{
				params: t.Object({ id: t.Number() }),
				body: t.Object({ title: t.Optional(title), done: t.Optional(t.Boolean()) })
			}
		)
		.delete(
			'/todos/:id',
			async ({ params, status }) => {
				const deleted = await db
					.delete(todos)
					.where(eq(todos.id, params.id))
					.returning({ id: todos.id })
				return deleted.length ? status(204) : status(404, todoNotFound)
			},
			{ params: t.Object({ id: t.Number() }) }
		)

export type App = ReturnType<typeof createApp>
