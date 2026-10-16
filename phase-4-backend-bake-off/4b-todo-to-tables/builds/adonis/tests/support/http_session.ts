export type TodoJson = { id: number; title: string; done: boolean }

export type Recorded = {
  method: string
  path: string
  status: number
  headers: string
  text: string
}

/**
 * An ordinary HTTP client with a cookie jar, used the way the README's curl
 * examples are: a first GET gives the session and XSRF-TOKEN cookies, and
 * requests that change data send the token back in X-XSRF-TOKEN. Every
 * response is recorded, headers included.
 */
export class HttpSession {
  #cookies = new Map<string, string>()
  readonly responses: Recorded[] = []

  constructor(readonly url: string) {}

  /**
   * A client for the app the test process itself serves (on PORT), which
   * shares the test's database transaction.
   */
  static forTestServer() {
    return new HttpSession(`http://localhost:${process.env.PORT}`)
  }

  /**
   * Forget the cookies (session and CSRF token), like a new HTTP client.
   */
  forget() {
    this.#cookies.clear()
  }

  /**
   * Any request, answered as { status, body } (body parsed when it is JSON).
   */
  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    if (!this.#cookies.has('XSRF-TOKEN')) await this.#fetch('GET', '/api/todos')

    const { status, text, contentType } = await this.#fetch(method, path, body, headers)
    const json = contentType.includes('json') && text ? JSON.parse(text) : undefined
    return { status, body: json ?? text }
  }

  /**
   * A request that must succeed; answers the JSON body.
   */
  async request(method: string, path: string, body?: unknown) {
    const { status, body: json } = await this.send(method, path, body)
    if (status >= 400)
      throw new Error(`${method} ${path} answered ${status}: ${JSON.stringify(json)}`)
    return json
  }

  signUp(email: string, password: string) {
    return this.request('POST', '/api/signup', { email, password })
  }

  signIn(email: string, password: string) {
    return this.request('POST', '/api/session', { email, password })
  }

  /**
   * The status a signed-out or signed-in list request gets.
   */
  async listStatus() {
    const { status } = await this.send('GET', '/api/todos')
    return status
  }

  async titles() {
    const todos = await this.list()
    return todos.map((todo) => todo.title)
  }

  async list(): Promise<TodoJson[]> {
    return ((await this.request('GET', '/api/todos')) as { data: TodoJson[] }).data
  }

  async #fetch(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${this.url}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        'cookie': [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        'x-xsrf-token': decodeURIComponent(this.#cookies.get('XSRF-TOKEN') ?? ''),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';')
      const index = pair.indexOf('=')
      this.#cookies.set(pair.slice(0, index), pair.slice(index + 1))
    }
    const text = await response.text()
    this.responses.push({
      method,
      path,
      status: response.status,
      headers: JSON.stringify([...response.headers]),
      text,
    })
    return {
      status: response.status,
      text,
      contentType: response.headers.get('content-type') ?? '',
    }
  }
}
