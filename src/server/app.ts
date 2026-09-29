import { openapi } from '@elysiajs/openapi'
import { Elysia } from 'elysia'
import { authRoutes } from './auth'
import type { Db } from './db'
import { todoRoutes } from './todos'

const somethingWentWrong = { error: 'Something went wrong' }

// Log the underlying cause, not the failed query and its parameters.
const logCause = (error: unknown) =>
	console.error('Unhandled error:', error instanceof Error ? (error.cause ?? error).toString() : error)

export const createApp = (db: Db) =>
	new Elysia({ prefix: '/api' })
		// Global, so unknown routes outside /api also answer with {error}.
		.onError({ as: 'global' }, ({ code, error, status }) => {
			switch (code) {
				case 'VALIDATION':
					// The server built a response that breaks the contract: a server error, not bad data.
					if (error.type === 'response') {
						// Where and why, not the response itself: it may hold people's data.
						console.error(`Response broke the contract at ${error.valueError?.path}: ${error.valueError?.message}`)
						return status(500, somethingWentWrong)
					}
					return status(422, { error: error.customError ?? 'Invalid request' })
				case 'PARSE':
					return status(400, { error: 'Request body must be valid JSON' })
				case 'NOT_FOUND':
					return status(404, { error: 'Not found' })
				default:
					logCause(error)
					return status(500, somethingWentWrong)
			}
		})
		.use(
			openapi({
				path: '/openapi',
				documentation: {
					info: {
						title: 'Todos API',
						version: '3.0.0',
						description:
							'A shared todo list. Sign up or sign in first: the server sets a `session` cookie that every todo operation needs. Every error body is `{"error": "…"}`: 400 malformed JSON, 401 not signed in, 404 no such todo, 409 email taken, 422 bad input, 500 server error.'
					},
					components: {
						securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'session' } }
					}
				}
			})
		)
		.use(authRoutes(db))
		.use(todoRoutes(db))

export type App = ReturnType<typeof createApp>
