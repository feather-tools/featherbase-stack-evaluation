import { createServer, type Server, type Socket, connect } from 'node:net'

// A TCP proxy in front of PostgreSQL, so a test can make "the database" go away
// and come back without stopping the shared server (which also holds real data).
// Runs under Bun and Node alike.
export const startDbProxy = async (databaseUrl: string) => {
	const target = new URL(databaseUrl)
	const sockets = new Set<Socket>()
	let server: Server | undefined
	let port = 0

	const listen = () =>
		new Promise<void>((resolve, reject) => {
			server = createServer((client) => {
				const upstream = connect(Number(target.port || 5432), target.hostname)
				for (const socket of [client, upstream]) {
					sockets.add(socket)
					socket.on('close', () => sockets.delete(socket))
					socket.on('error', () => {})
				}
				client.pipe(upstream).pipe(client)
				client.on('close', () => upstream.destroy())
				upstream.on('close', () => client.destroy())
			})
			server.once('error', reject)
			server.listen(port, 'localhost', () => {
				port = (server!.address() as { port: number }).port
				resolve()
			})
		})

	await listen()
	const url = new URL(databaseUrl)
	url.hostname = 'localhost'
	url.port = String(port)

	return {
		url: url.toString(),
		// The database goes away: open connections drop and new ones are refused.
		stop: () =>
			new Promise<void>((resolve) => {
				for (const socket of sockets) socket.destroy()
				server!.close(() => resolve())
			}),
		// The database comes back on the same address.
		start: listen
	}
}
