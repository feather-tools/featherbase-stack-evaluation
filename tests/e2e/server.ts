import { type ChildProcess, execFileSync, spawn } from 'node:child_process'

export const createTestDatabase = () =>
	execFileSync('bun', ['tests/support/test-db-cli.ts', 'create'], { encoding: 'utf8' })

export const dropTestDatabase = (url: string) =>
	execFileSync('bun', ['tests/support/test-db-cli.ts', 'drop', url], { stdio: 'inherit' })

// Starts the production server (built UI + API) and waits until it answers.
export const startServer = async (databaseUrl: string, port: number) => {
	// Otherwise a server left over from another run would pass the readiness check below.
	if (await fetch(`http://localhost:${port}/`).then(() => true, () => false)) {
		throw new Error(`Port ${port} is already in use; stop whatever is listening there`)
	}
	const child = spawn('bun', ['src/server/index.ts'], {
		env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DATABASE_URL: databaseUrl },
		stdio: ['ignore', 'ignore', 'inherit']
	})
	const deadline = Date.now() + 15_000
	while (Date.now() < deadline) {
		try {
			if ((await fetch(`http://localhost:${port}/api/todos`)).ok) return child
		} catch {}
		await new Promise((resolve) => setTimeout(resolve, 100))
	}
	child.kill()
	throw new Error(`Server did not start on port ${port}`)
}

export const stopServer = (child: ChildProcess) =>
	new Promise<void>((resolve) => {
		if (child.exitCode !== null) return resolve()
		child.once('exit', () => resolve())
		child.kill('SIGTERM')
	})
