import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { freePort } from '#tests/support/free_port'
import { createServer } from 'node:net'
import { spawn, type ChildProcess } from 'node:child_process'

/**
 * Running the real app as a separate process: "Keep my todos" (basic-todos),
 * plus two checks of how the app runs (stopping cleanly, taking its database
 * from the environment) that ENGINEERING.md leaves to review.
 *
 * The server runs against the run's throwaway database, so its writes are
 * real commits (a separate process can't see the other tests' rolled-back
 * transactions). The table is emptied afterwards.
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

  /**
   * Browser-like request: keeps cookies and sends the CSRF token the way the
   * Todos page (Tuyau) does. The token cookie comes from GET /api/todos, not
   * the page, so this works before the browser assets have been built.
   */
  async request(method: string, path: string, body?: unknown) {
    if (!this.#cookies.has('XSRF-TOKEN')) this.#remember(await fetch(`${this.url}/api/todos`))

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

/**
 * Whether nothing is listening on the port any more.
 */
function portIsFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const probe = createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, 'localhost', () => probe.close(() => resolve(true)))
  })
}

test.group('Running the app as its own process', (group) => {
  let server: ServerProcess

  group.each.setup(async () => {
    server = new ServerProcess(await freePort())
    return async () => {
      await server.stop()
      await db.from('todos').delete()
    }
  })

  test('Come back later: after a restart my list is exactly as I left it', async ({ assert }) => {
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

  test('stops within seconds, frees its port and starts on it again', async ({ assert }) => {
    await server.start()

    const stoppedIn = await server.stop()

    assert.isBelow(stoppedIn, 5000)
    assert.isTrue(await portIsFree(server.port))
    await server.start()
    assert.deepEqual(await server.list(), [])
  }).timeout(60_000)

  test('uses the database given in DATABASE_URL', async ({ assert }) => {
    /**
     * .env points at the development database; this run's DATABASE_URL
     * (inherited by the app process) points at its throwaway database. A row
     * written straight into the throwaway database must show up in the app.
     */
    assert.match(new URL(process.env.DATABASE_URL!).pathname, /^\/todo_adonis_t_/)
    await db.table('todos').insert({
      title: 'Written straight to the test database',
      done: false,
      created_at: new Date(),
      updated_at: new Date(),
    })

    await server.start()

    const todos = await server.list()
    const titles = todos.map((todo) => todo.title)
    assert.deepEqual(titles, ['Written straight to the test database'])
  }).timeout(60_000)
})
