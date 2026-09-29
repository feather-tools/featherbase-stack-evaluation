# Framework usage

For every capability the application needs: **native** (Elysia/Bun, or its
official ecosystem, and which facility) or **custom** (and why).

| Capability | Native / custom | How |
|---|---|---|
| HTTP server and routing | native | Elysia on Bun (`new Elysia({ prefix: '/api' })`, `.get/.post/.patch/.delete`) — `src/server/app.ts` |
| Request validation (body, path params) | native | Elysia `t` schemas; a blank title or one containing NUL fails the title `pattern`, and the schema's `error` function picks the message |
| Title trimming | custom | One `.trim()` in the handler: `t` validates but has no built-in trim transform |
| Error responses (422, 400, 404, 500) | native + small custom mapping | Elysia `onError` lifecycle hook; the mapping to `{error}` bodies and the generic 500 message is ours, so no SQL or stack trace reaches clients |
| Database access | native (ecosystem) | Drizzle ORM (Elysia's documented database integration) over Bun's built-in Postgres client, `drizzle-orm/bun-sql`; all queries parameterized |
| Schema and migrations | native (ecosystem) | `drizzle-kit generate` writes committed SQL in `drizzle/`; `bun run db:migrate` applies it with Drizzle's migrator. Never run on startup |
| Typed browser API client | native | Eden Treaty `treaty<App>()` — types come from the server routes, no hand-written interfaces |
| Serving the built UI | native | `@elysiajs/static` over `dist/`, production only |
| Browser UI and build | native | React + Vite (`@vitejs/plugin-react`); Vite dev server on 5203 proxies `/api` to 8103 |
| Browser state, filters, counts | native | React `useState`; filters and counts are derived from the loaded list |
| Enter to add/save, Escape to cancel | native + one handler | Enter is native `<form>` submission; Escape is a single `onKeyDown` on the rename field |
| Configuration | native | Bun loads `.env`; `DATABASE_URL` and `PORT` from the environment |
| API tests | native | `bun test` with Eden `treaty(app)` against the real app (Elysia's documented pattern) |
| Stopping cleanly | native + two signal handlers | `app.stop()` and closing the Postgres client on SIGINT/SIGTERM — `src/server/index.ts`; tested against `bun run start` |
| Showing a failed Add | plain React | the server's `{error}` message in a `role="alert"` paragraph |
| Browser tests | ecosystem | Playwright, driving the UI by accessible names against the production build |
| Disposable test databases | custom | `tests/support/test-db.ts` creates and migrates `todo_elysia_t_*` and drops it; no ecosystem tool does this |
| Starting/stopping the server in browser tests | custom | `tests/e2e/server.ts`: the restart scenario needs to stop and restart the real server, which Playwright's `webServer` can't do mid-test |
