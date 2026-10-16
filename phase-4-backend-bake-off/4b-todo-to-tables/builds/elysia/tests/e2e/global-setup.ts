import { createTestDatabase, dropTestDatabase, freePort, startServer, stopServer } from './server'

// One production server on a free port for all browser tests. Workers start
// after this, so they see these variables (playwright.config.ts reads the URL).
export default async function globalSetup() {
	const databaseUrl = createTestDatabase()
	const port = await freePort()
	const server = await startServer(databaseUrl, port).catch((error) => {
		dropTestDatabase(databaseUrl)
		throw error
	})
	process.env.E2E_BASE_URL = `http://localhost:${port}`
	process.env.E2E_DATABASE_URL = databaseUrl
	return async () => {
		await stopServer(server)
		dropTestDatabase(databaseUrl)
	}
}
