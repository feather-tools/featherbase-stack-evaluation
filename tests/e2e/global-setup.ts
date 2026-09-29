import { E2E_PORT } from './port'
import { createTestDatabase, dropTestDatabase, startServer, stopServer } from './server'

export default async function globalSetup() {
	const databaseUrl = createTestDatabase()
	const server = await startServer(databaseUrl, E2E_PORT).catch((error) => {
		dropTestDatabase(databaseUrl)
		throw error
	})
	return async () => {
		await stopServer(server)
		dropTestDatabase(databaseUrl)
	}
}
