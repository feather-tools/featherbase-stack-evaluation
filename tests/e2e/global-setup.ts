import { createTestDatabase, dropTestDatabase, startServer, stopServer } from './server'

export const E2E_PORT = 8113

export default async function globalSetup() {
	const databaseUrl = createTestDatabase()
	process.env.E2E_DATABASE_URL = databaseUrl
	const server = await startServer(databaseUrl, E2E_PORT).catch((error) => {
		dropTestDatabase(databaseUrl)
		throw error
	})
	return async () => {
		await stopServer(server)
		dropTestDatabase(databaseUrl)
	}
}
