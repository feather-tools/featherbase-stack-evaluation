import { Elysia } from 'elysia'
import { showTimesIn } from '../shared/field-types'
import { apiDocs } from './api-docs'
import { authRoutes } from './auth'
import type { Db } from './db'
import { isDatabaseUnavailable } from './errors'
import { healthRoutes } from './health'
import { projectRoutes } from './projects'
import { TableError } from './tables/ddl'
import { tableDocumentsFrom } from './tables/openapi'
import { tableRoutes } from './tables/routes'

// The server has no viewer: date-times it reads or writes as text are UTC, and say so.
showTimesIn('UTC')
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
					// A refused table change or record write (change 07): its status and message.
					if (error instanceof TableError) return status(error.status, { error: error.message, ...error.details })
					// Nothing was saved; say so plainly. Bun's client reconnects once the database is back.
					if (isDatabaseUnavailable(error)) {
						return status(503, { error: "Can't save right now: the database is unavailable. Try again shortly." })
					}
					logCause(error)
					return status(500, somethingWentWrong)
			}
		})
		.use(apiDocs(tableDocumentsFrom(db)))
		.use(authRoutes(db))
		.use(todoRoutes(db))
		.use(projectRoutes(db))
		.use(healthRoutes(db))
		.use(tableRoutes(db))

export type App = ReturnType<typeof createApp>
