import { join } from 'node:path'
import { staticPlugin } from '@elysiajs/static'
import { Elysia } from 'elysia'
import { createApp } from './app'
import type { Db } from './db'

// The browser's views have addresses (change 06); each is the same page.
// Only these (/, /my-tasks, /projects, /projects/:id): any other unknown path is still a 404.
// The whole server: the API, plus the built UI from `ui` (a folder) in production.
export const createServer = async (db: Db, { ui }: { ui?: string } = {}) => {
	const server = new Elysia().use(createApp(db))
	if (!ui) return server
	const page = () => Bun.file(join(ui, 'index.html'))
	const hidden = { detail: { hide: true } }
	return server
		.get('/my-tasks', page, hidden)
		.get('/projects', page, hidden)
		.get('/projects/:id', page, hidden)
		.use(await staticPlugin({ assets: ui, prefix: '/', indexHTML: true }))
}
