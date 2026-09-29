// Recognising database errors. Drizzle wraps the driver's error in `cause`.
type PostgresFailure = { code?: string; errno?: string }

export const postgresFailure = (error: unknown): PostgresFailure | undefined => {
	for (let current = error; current instanceof Error; current = current.cause) {
		if (current.name === 'PostgresError' || 'errno' in current) return current as PostgresFailure
	}
	return undefined
}

// SQLSTATE 23503: a referenced row doesn't exist, or is still referenced.
export const isForeignKeyViolation = (error: unknown) => postgresFailure(error)?.errno === '23503'

// The database can't be reached (stopped, restarting, network gone), as
// opposed to a query that failed. Bun's client reconnects by itself later.
const unavailableCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE'])
export const isDatabaseUnavailable = (error: unknown) => {
	for (let current = error; current instanceof Error; current = current.cause) {
		const code = (current as { code?: unknown }).code
		if (typeof code === 'string' && (code.startsWith('ERR_POSTGRES_CONNECTION') || unavailableCodes.has(code))) {
			return true
		}
	}
	return false
}
