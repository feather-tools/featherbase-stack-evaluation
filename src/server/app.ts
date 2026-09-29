import { Elysia } from 'elysia'
import { authRoutes } from './auth'
import type { Db } from './db'
import { todoRoutes } from './todos'

export const createApp = (db: Db) =>
	new Elysia({ prefix: '/api' })
		// Global, so unknown routes outside /api also answer with {error}.
		.onError({ as: 'global' }, ({ code, error, status }) => {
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
		.use(authRoutes(db))
		.use(todoRoutes(db))

export type App = ReturnType<typeof createApp>
