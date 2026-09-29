import { staticPlugin } from '@elysiajs/static'
import { Elysia } from 'elysia'
import { createApp } from './app'
import { createDb } from './db'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set')
const port = Number(process.env.PORT ?? 8103)
const db = createDb(url)

const server = new Elysia().use(createApp(db))

// In production the built UI in dist/ is served alongside the API.
if (process.env.NODE_ENV === 'production') {
	server.use(await staticPlugin({ assets: 'dist', prefix: '/', indexHTML: true }))
}

server.listen(port)
console.log(`Listening on http://localhost:${port}`)

const shutdown = async () => {
	await server.stop()
	await db.$client.close()
	process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
