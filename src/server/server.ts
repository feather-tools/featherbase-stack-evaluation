import { join } from 'node:path'
import { staticPlugin } from '@elysiajs/static'
import { Elysia } from 'elysia'
import { createApp } from './app'
import type { Db } from './db'

// The page, rendered in the theme remembered in the `theme` cookie, so a
// dark page never flashes light while loading. Light unless it says dark.
export const renderPage = (html: string, theme: unknown) =>
	theme === 'dark' ? html.replace('<html lang="en">', '<html lang="en" class="dark" style="color-scheme: dark">') : html

// The whole server: the API, plus the built UI from `ui` (a folder) in production.
// The browser's views have addresses (change 06); each is the same page. Only
// these (/, /my-tasks, /projects, /projects/:id, and the tables' pages): any other unknown path is still a 404.
export const createServer = async (db: Db, { ui }: { ui?: string } = {}) => {
	const server = new Elysia().use(createApp(db))
	if (!ui) return server
	// Read on each request (it's small): a new build is served without a restart.
	const page = async ({ cookie }: { cookie: Record<string, { value?: unknown }> }) =>
		new Response(renderPage(await Bun.file(join(ui, 'index.html')).text(), cookie.theme?.value), {
			headers: { 'content-type': 'text/html; charset=utf-8' }
		})
	const hidden = { detail: { hide: true } }
	return server
		.get('/', page, hidden)
		.get('/my-tasks', page, hidden)
		.get('/projects', page, hidden)
		.get('/projects/:id', page, hidden)
		.get('/tables/new', page, hidden)
		.get('/tables/:id', page, hidden)
		.get('/tables/:id/columns', page, hidden)
		.get('/tables/:id/import', page, hidden)
		.use(await staticPlugin({ assets: ui, prefix: '/', indexHTML: false }))
}
