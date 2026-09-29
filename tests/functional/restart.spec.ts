import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { freePort } from '#tests/support/free_port'
import { spawn, type ChildProcess } from 'node:child_process'

/**
 * "Keep my todos": changes survive stopping and starting the app.
 *
 * This runs the real server as a separate process against the run's
 * throwaway database, so its writes are real commits (a separate process
 * can't see the other tests' rolled-back transactions). The table is emptied
 * afterwards.
 */

type TodoJson = { id: number; title: string; done: boolean }

class ServerProcess {
  #child?: ChildProcess
  readonly url: string
  #cookies = new Map<string, string>()

  constructor(readonly port: number) {
    this.url = `http://localhost:${port}`
  }

  async start() {
    this.#child = spawn(process.execPath, ['--import', '@poppinss/ts-exec', 'bin/server.ts'], {
      cwd: app.appRoot,
      env: { ...process.env, PORT: String(this.port), NODE_ENV: 'test' },
      stdio: 'ignore',
    })

    for (let attempt = 0; attempt < 150; attempt++) {
      try {
        const response = await fetch(`${this.url}/api/todos`)
        if (response.ok) return
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`server on port ${this.port} did not become ready`)
  }

  async stop() {
    const child = this.#child
    if (!child || child.exitCode !== null) return
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGTERM')
    await exited
  }

  /**
   * Browser-like request: keeps cookies and sends the CSRF token the way the
   * Todos page (Tuyau) does.
   */
  async request(method: string, path: string, body?: unknown) {
    if (!this.#cookies.has('XSRF-TOKEN')) await this.#remember(await fetch(`${this.url}/`))

    const response = await fetch(`${this.url}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'cookie': [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'x-xsrf-token': decodeURIComponent(this.#cookies.get('XSRF-TOKEN') ?? ''),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    this.#remember(response)
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}`)
    return response.status === 204 ? undefined : response.json()
  }

  async list(): Promise<TodoJson[]> {
    const response = await fetch(`${this.url}/api/todos`)
    return ((await response.json()) as { data: TodoJson[] }).data
  }

  #remember(response: Response) {
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';')
      const index = pair.indexOf('=')
      this.#cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
  }
}

test.group('Keep my todos', (group) => {
  let server: ServerProcess

  group.each.setup(async () => {
    server = new ServerProcess(await freePort())
    return async () => {
      await server.stop()
      await db.from('todos').delete()
    }
  })

  test('come back later: the list is exactly as I left it after a restart', async ({ assert }) => {
    await server.start()

    const add = async (title: string) =>
      ((await server.request('POST', '/api/todos', { title })) as { data: TodoJson }).data
    const milk = await add('Buy milk')
    const dog = await add('Walk the dog')
    const mum = await add('Call mum')
    await server.request('PATCH', `/api/todos/${milk.id}`, { done: true })
    await server.request('PATCH', `/api/todos/${dog.id}`, { title: 'Walk the cat' })
    await server.request('DELETE', `/api/todos/${mum.id}`)
    const before = await server.list()

    await server.stop()
    await assert.rejects(() => fetch(`${server.url}/api/todos`))
    await server.start()

    const after = await server.list()
    assert.deepEqual(after, before)
    assert.deepEqual(
      after.map(({ title, done }) => ({ title, done })),
      [
        { title: 'Walk the cat', done: false },
        { title: 'Buy milk', done: true },
      ]
    )
  }).timeout(60_000)
})
