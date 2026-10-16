import app from '@adonisjs/core/services/app'
import { spawn, type ChildProcess } from 'node:child_process'
import { HttpSession } from '#tests/support/http_session'

export type { TodoJson } from '#tests/support/http_session'

/**
 * The real app (bin/server.ts) as a separate process on a given port, using
 * this run's throwaway database, and an HTTP client for it that behaves like
 * the README's curl examples: it keeps cookies and sends the CSRF token.
 */
export class ServerProcess extends HttpSession {
  #child?: ChildProcess

  constructor(
    readonly port: number,
    readonly env: Record<string, string> = {}
  ) {
    super(`http://localhost:${port}`)
  }

  async start() {
    this.#child = spawn(process.execPath, ['--import', '@poppinss/ts-exec', 'bin/server.ts'], {
      cwd: app.appRoot,
      env: { ...process.env, PORT: String(this.port), NODE_ENV: 'test', ...this.env },
      stdio: 'ignore',
    })

    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        await fetch(`${this.url}/api/todos`)
        return
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`server on port ${this.port} did not become ready`)
  }

  /**
   * Asks the app to stop (SIGTERM) and waits for it to exit. Returns how
   * long that took, in milliseconds.
   */
  async stop() {
    const child = this.#child
    if (!child || child.exitCode !== null) return 0
    const startedAt = Date.now()
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGTERM')
    await exited
    return Date.now() - startedAt
  }
}
