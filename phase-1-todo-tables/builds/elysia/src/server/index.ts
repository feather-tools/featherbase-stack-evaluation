import { createDb } from './db'
import { MAX_REQUEST_BYTES } from './limits'
import { createServer } from './server'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')
const port = Number(process.env.PORT ?? 8103)
const db = createDb(url)

// In production the built UI in dist/ is served alongside the API.
const server = await createServer(db, { ui: process.env.NODE_ENV === 'production' ? 'dist' : undefined })

// The app answers a request over the limit with a 413 and a message; Bun's own
// limit, twice as high, only stops what the app never gets to read.
server.listen({ port, maxRequestBodySize: MAX_REQUEST_BYTES * 2 })
console.log(`Listening on http://localhost:${port}`)

// Stopping never waits forever: requests get 5 seconds to finish, and the
// database connections are closed after at most 5 more.
const shutdown = async () => {
	await Promise.race([server.stop(), Bun.sleep(5000)])
	await db.$client.close({ timeout: 5 })
	process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
