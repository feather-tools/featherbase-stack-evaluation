// The server entry: the API, and in production the built browser app, in one Bun process.
import { staticPlugin } from '@elysiajs/static'
import { loadConfig } from './config'
import { createServer } from './server'

const config = loadConfig()
const server = await createServer({
  databaseUrl: config.databaseUrl,
  authSecret: config.authSecret,
  baseURL: config.production ? `http://localhost:${config.port}` : config.webOrigin,
  trustedOrigins: [config.webOrigin, `http://localhost:${config.port}`],
  faults: { failAfterRow: config.failImportAfterRow, failOnceAfterRow: config.failImportOnceAfterRow },
})

let app = server.app
if (config.production) {
  // the built app is served from dist/, and any other path falls back to index.html for the router
  app = app
    .use(await staticPlugin({ assets: 'dist', prefix: '/', indexHTML: true }))
    // deep links (/tables/1) load the app; unknown /api paths stay 404s
    .get('/*', ({ path, status }) => (path.startsWith('/api/') ? status(404, { message: 'Not found.' }) : Bun.file('dist/index.html'))) as unknown as typeof app
}
app.listen(config.port)
console.log(`Featherbase on http://localhost:${config.port}${config.failImportAfterRow !== undefined ? ` (imports fail after row ${config.failImportAfterRow})` : ''}`)

// Graceful stop: no new requests; a running import may finish, else the heartbeat marks it Interrupted.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    await app.stop()
    await server.stop(true)
    process.exit(0)
  })
}
