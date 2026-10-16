// Browser tests against the production build: a throwaway fb2_elysia_t_ database, a free port,
// seeded people, then Playwright; the server is stopped and the database dropped afterwards.
// Usage: bun run test:e2e [playwright args]
import { Client } from 'pg'

const base = new URL(Bun.env.DATABASE_URL!)
const name = `fb2_elysia_t_e2e_${Date.now().toString(36)}`
const url = new URL(base)
url.pathname = `/${name}`
const password = `e2e-${crypto.randomUUID()}`
const free = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } })
const port = free.port
free.stop(true)

const run = async (cmd: string[], env: Record<string, string> = {}) => {
  const p = Bun.spawn(cmd, { stdout: 'inherit', stderr: 'inherit', env: { ...process.env, ...env } })
  const code = await p.exited
  if (code !== 0) throw new Error(`${cmd.join(' ')} exited ${code}`)
}

const admin = new Client({ connectionString: base.toString() })
await admin.connect()
await admin.query(`create database "${name}"`)
let server: ReturnType<typeof Bun.spawn> | undefined
let code = 1
try {
  const env = { DATABASE_URL: url.toString(), SEED_PASSWORD: password }
  await run(['bun', 'src/server/db/migrate.ts'], env)
  await run(['bun', 'scripts/seed.ts'], env)
  await run(['bunx', 'vite', 'build', '--logLevel', 'warn'])
  server = Bun.spawn(['bun', 'src/server/index.ts'], {
    stdout: 'inherit', stderr: 'inherit',
    // the first import that reaches row 5,000 fails once, for slice 7's "force a failure … then Run again"
    env: { ...process.env, ...env, NODE_ENV: 'production', PORT: String(port), WEB_ORIGIN: `http://localhost:${port}`, FB_FAIL_IMPORT_ONCE_AFTER_ROW: '5000' },
  })
  for (let i = 0; i < 100; i++) {
    const ok = await fetch(`http://localhost:${port}/api/me`).then((r) => r.status === 401).catch(() => false)
    if (ok) break
    await Bun.sleep(100)
  }
  const pw = Bun.spawn(['bunx', 'playwright', 'test', ...process.argv.slice(2)], {
    stdout: 'inherit', stderr: 'inherit',
    env: { ...process.env, BASE_URL: `http://localhost:${port}`, E2E_PASSWORD: password },
  })
  code = await pw.exited
} finally {
  server?.kill('SIGTERM')
  await server?.exited
  await admin.query(`drop database if exists "${name}" with (force)`)
  await admin.end()
}
process.exit(code)
