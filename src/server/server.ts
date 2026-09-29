import { staticPlugin } from '@elysiajs/static'
import { Elysia } from 'elysia'
import { createApp } from './app'
import type { Db } from './db'

// The whole server: the API, plus the built UI from `ui` (a folder) in production.
export const createServer = async (db: Db, { ui }: { ui?: string } = {}) => {
	const server = new Elysia().use(createApp(db))
	return ui ? server.use(await staticPlugin({ assets: ui, prefix: '/', indexHTML: true })) : server
}
