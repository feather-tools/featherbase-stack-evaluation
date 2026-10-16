# Framework usage

For each capability the application needs: **native** (the Encore.ts or
official ecosystem facility used) or **custom** (and why).

| Capability | Native / custom | How |
| --- | --- | --- |
| Project scaffold | native | `encore app create --example=ts/react-starter` (Encore + React + Vite + Tailwind) |
| HTTP endpoints | native | `api()` from `encore.dev/api` in `todo/todo.ts` |
| Request parsing and type checks | native | Encore checks request bodies and path parameters against the TypeScript request types at runtime |
| Titles without NUL characters | native | `MatchesRegexp<"^[^\x00]*$">` from `encore.dev/validate` on the title fields; Encore answers `invalid_argument` before the handler runs (the rule must be written on the field itself, not through a type alias) |
| Id range check | custom | Encore parses `1.5` or `1e30` as numbers, which Postgres then rejects. `checkId` in `todo/todo.ts` answers `not_found` for any id that isn't a positive safe integer |
| Version range check | native range, custom whole-number rule | `version: number & Min<1> & Max<2147483647>` (`encore.dev/validate`) answers `invalid_argument` before the handler; Encore has no integer type, so the handler refuses a fraction like `1.5` with `APIError.invalidArgument` |
| Title rules (trim, 1–200 characters, no line breaks) | custom | Encore's validators (`encore.dev/validate`) run before trimming and can't transform a value, and the rule counts characters after trimming. `cleanTitle` in `todo/titles.ts` throws `APIError.invalidArgument(...).withDetails({ rule })`; `titleProblem` also finds existing titles that break the rules (`GET /todos/title-problems`) |
| Idempotency keys | native header, custom rule | `key?: Header<"Idempotency-Key">` on create and change requests (the generated client sends it as a header); the rows keep `create_key` / `change_key`, so a repeat returns the first result |
| Competing edits | native error, custom rule | `version` required in `PATCH /todos/:id` (Encore rejects a missing one); a stale one gets `APIError.aborted(...).withDetails({ current })`, i.e. `409` with the current todo |
| Projects, delete protection | native | `api()` endpoints in `todo/projects.ts`; `ON DELETE RESTRICT` in migration 4 backs the `failed_precondition` answer |
| Database outage | custom | Encore's pool waits 30 s for a connection when the database is gone. `todo/health.ts` races `SELECT 1` against 2 s (shared, trusted for 1 s); the auth handler and the service middleware check it first and answer `APIError.unavailable` (`503`) |
| Readiness | custom | `GET /ready` (`todo/health.ts`): a fresh probe plus `schema_migrations` at `SCHEMA_VERSION`. Encore's own `/__encore/healthz` only says the process is up |
| Error responses | native | `APIError` (`invalidArgument`, `notFound`, `internal`) and Encore's standard error JSON |
| Hiding internal error text | native facility, custom rule | Encore sends an unexpected error's own text in `internal_message`. A service middleware (`middleware()` in `todo/encore.service.ts`) logs the original with `encore.dev/log`, then replaces it with `APIError.internal` and a fixed message |
| Sign-in check | native | `authHandler` + `Gateway` (`encore.dev/auth`) in `todo/auth.ts`, reading a typed `Cookie<"session">`. Todo endpoints set `auth: true`, so Encore answers `401` before the handler runs; `getAuthData()` names the caller |
| Session cookie | native | `Cookie<"session">` fields in the sign-up, sign-in and sign-out responses (`httpOnly`, `sameSite: "Lax"`, `maxAge`) |
| Email and password rules | native | `IsEmail` and `MinLen<8>` from `encore.dev/validate` on the sign-up fields |
| Password hashing | custom | Encore has no password facility. Node's built-in `crypto.scrypt` with a per-password salt, compared with `timingSafeEqual` |
| Session store | custom | Encore has no session store. A random token in the cookie; its SHA-256 and expiry in the `sessions` table |
| Database | native | `SQLDatabase` from `encore.dev/storage/sqldb`. Encore provisions local Postgres in Docker |
| Schema migrations | native | Numbered `todo/migrations/*.up.sql`, applied by `encore run` and `encore test`, tracked by Encore in `schema_migrations` |
| Migration command (production) | custom | Encore's self-hosted image doesn't migrate and Encore has no migrate command. `scripts/migrate.ts` (`npm run migrate`) applies the same files to `DATABASE_URL`, one transaction per file, recorded in Encore's own `schema_migrations` table, under an advisory lock. Chosen over golang-migrate (Encore's engine), whose Postgres driver leaves a failed run "dirty" until forced by hand |
| Production start | native image, custom launcher | `encore build docker --skip-config` (`npm run build:prod`) builds the image; `scripts/start.ts` (`npm start`) writes Encore's infra config from `DATABASE_URL` and runs the image with `ENCORE_INFRA_CONFIG_PATH` pointing at it |
| Priority values | native | `"low" \| "normal" \| "high"` on the request types; Encore rejects anything else with `invalid_argument` |
| Request side of the API contract | native | Encore validates every request against the endpoint types, which are the contract's source |
| Published API contract (OpenAPI 3.1) | native generator, custom finishing | `encore gen client --lang=openapi` gives paths and schemas (as OpenAPI 3.0, with `T \| null` wrong, no auth, no specific errors). `scripts/contract.ts` (`npm run contract`) makes it 3.1 and adds auth, cookies, errors and validation rules from a table of operations; the result is committed as `todo/contract/openapi.json` and served by an `api.raw` endpoint at `GET /openapi.json`. `npm run check` fails if it is stale. The browser suite validates it against the official OpenAPI 3.1 schema (`@hyperjump/json-schema`) as well as with swagger-parser |
| Response side of the API contract | native facility, custom rule | A service middleware (`checkResponses` in `todo/contract.ts`) validates every typed response against the document with Ajv (JSON Schema 2020-12); a mismatch is logged and becomes `500 internal` |
| Browser API client | native | `encore gen client` (`npm run gen`, run by `build`, `dev` and `check`), from the same app model the published contract is generated from, so an incompatible server change fails `npm run check`. writes the typed `src/lib/client.ts`. It isn't committed: it embeds the checkout's local app id, so committing it dirtied every fresh clone. `requestInit: { credentials: "include" }` sends the session cookie from the hot-reload UI; Encore's local CORS allows credentials |
| Serving the UI | native | `api.static` in `web/web.ts` serves the Vite build from `web/dist` |
| Ports | native (CLI flag) | `encore run --port`, fed from `API_PORT` by `npm run serve`; Vite reads `WEB_PORT` and `API_PORT` in `vite.config.ts` |
| UI | native (ecosystem) | React 19 + Vite + Tailwind CSS 4 (`@tailwindcss/vite`); component state with `useState`; a global `:focus-visible` outline in `src/index.css` |
| Component library (change 06) | official ecosystem | shadcn/ui set up with its CLI (`components.json`, `src/components/ui/`): Sidebar (with its phone sheet), DropdownMenu, Checkbox, Button, Input; lucide-react icons. React 19 because the generated components pass `ref` as a prop |
| Views (change 06) | custom | A small hash-route hook (`src/route.ts`): `#/my-tasks`, `#/all-tasks`, `#/projects`, `#/projects/<id>`. Encore's `api.static` has no single-page fallback and the paths belong to the API |
| Starred projects (change 06) | native | `api()` endpoints in `todo/stars.ts` (`GET /stars`, `PUT`/`DELETE /stars/:projectId`), migration 5 (`stars` table, cascading deletes) |
| Drag to move (change 06) | custom | Native HTML5 drag and drop (shadcn has none); the actions menu and "Move selected to" are the keyboard routes |
| Light / dark theme (change 06) | custom | A `theme` cookie; an inline script in `index.html` sets the `dark` class before the first paint; shadcn's CSS variables do the rest |
| Migration tests | custom | Vitest (`npm run test:migrate`, `vitest.scripts.config.ts`) against throwaway `todo_encore_t_*` databases on a real Postgres |
| Focus after actions, current-only feedback | custom | React state: a "focus next" selector applied after render, and one feedback slot ("Saving…", "Saved." or an error) in `src/TodoList.tsx` / `src/saves.ts`; errors are `role="alert"` next to their field, tied with `aria-describedby` / `aria-invalid` |
| Accessibility checks | official ecosystem | `@axe-core/playwright` in `e2e/usability.spec.ts` |
| Server tests | native | `encore test` runs Vitest with a throwaway test database. Calls go through `~encore/clients` with an explicit `authData`, so Encore's validation and auth checks run (direct calls skip them) |
| Stopping the database in tests | custom | Browser tests `docker stop` / `docker start` the e2e namespace's Encore Postgres container (`sqldb-<app id>-e2e-*`); `encore run` reconnects by itself |
| Browser tests | official ecosystem | Playwright (`e2e/`) against `encore run --namespace e2e`, so tests get their own databases. Global setup empties them (a superuser connection from `encore db conn-uri --superuser`, via `pg`) and signs in a test owner whose session every test shares |
| Server start/stop in browser tests | custom | Playwright's `webServer` can't restart the server mid-run, and "Come back later" needs a restart. `e2e/server.ts` starts and stops `encore run` itself, on a free port that `playwright.config.ts` picks once per run |
