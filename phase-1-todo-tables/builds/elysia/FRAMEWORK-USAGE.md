# Framework usage

For every capability the application needs: **native** (Elysia/Bun, or its
official ecosystem, and which facility) or **custom** (and why).

| Capability | Native / custom | How |
|---|---|---|
| HTTP server and routing | native | Elysia on Bun (`new Elysia({ prefix: '/api' })`, `.get/.post/.patch/.delete`) — `src/server/app.ts` |
| Request validation (body, path params) | native | Elysia `t` schemas; a blank title or one containing NUL fails the title `pattern`, and the schema's `error` function picks the message |
| Title trimming | custom | One `.trim()` in the handler: `t` validates but has no built-in trim transform |
| Error responses (400, 401, 404, 409, 422, 500) | native + small custom mapping | Elysia `onError` lifecycle hook; the mapping to `{error}` bodies and the generic 500 message is ours, so no SQL or stack trace reaches clients |
| Database access | native (ecosystem) | Drizzle ORM (Elysia's documented database integration) over Bun's built-in Postgres client, `drizzle-orm/bun-sql`; all queries parameterized |
| Schema and migrations | native (ecosystem) | `drizzle-kit generate` writes committed SQL in `drizzle/`; `bun run db:migrate` applies it with Drizzle's migrator. Never run on startup |
| Typed browser API client | native | Eden Treaty `treaty<App>()`: types come from the same route schemas as the OpenAPI document, with no hand-written interfaces; an incompatible server change fails `tsc` for the browser |
| Serving the built UI | native | `@elysiajs/static` over `dist/`, production only — `createServer` in `src/server/server.ts` |
| Browser UI and build | native (ecosystem) | React + Vite (`@vitejs/plugin-react`); Vite dev server on `WEB_PORT` (5203) proxies `/api` to `PORT` (8103), read by `vite.config.ts` from the environment or `.env` |
| Browser state, filters, counts | native | React `useState`; filters and counts are derived from the loaded list |
| Enter to add/save, Escape to cancel | native + one handler | Enter is native `<form>` submission; Escape is a single `onKeyDown` on the rename field |
| Password hashing | native (runtime) | `Bun.password.hash`/`verify`, argon2id — `src/server/auth.ts` |
| Session cookie | native | Elysia's reactive `cookie` with a `t.Cookie` schema; `set({ httpOnly, sameSite: 'lax', path, expires })` and `remove()` |
| "Signed in" guard on routes | native | An Elysia `macro` (`auth: true`) whose `resolve` returns 401 or adds a typed `user` to the handler |
| Sessions (store, expiry, sign-out) | custom | Elysia has no session store and no authentication. A `sessions` table holds the SHA-256 of a random token. Better Auth (Elysia's recommended integration) was not used: it is mounted outside Elysia's schemas, so Eden, response checking and the OpenAPI contract of change 03 wouldn't cover it — see change 02 design |
| Email taken | native (ecosystem) | Drizzle `onConflictDoNothing` on the unique email; no row back means 409 |
| Who created / last changed a todo | native (ecosystem) | Drizzle `alias(users, …)` twice with `leftJoin`; nested selections become `null` when there is no user |
| Published API contract (OpenAPI 3.1) | native (official plugin) + custom repair | `@elysiajs/openapi` generates `/api/openapi/json` (3.1.2) and a Scalar UI at `/api/openapi` from the route schemas; shared shapes registered with `.model()` appear under `components.schemas`; the session cookie is an `apiKey` security scheme, added to guarded routes by the `auth` macro's `detail`; its `exclude.paths` option keeps the production UI's routes out. Custom: the plugin's output isn't valid 3.1 (fragment `$id`s from `.model()`, bare `$ref: "Todo"` inside arrays, 3.0 `nullable`, `content: {type: "void"}` on 204s) and it has no option for these, so a local `onAfterHandle` returns a repaired copy — `src/server/api-docs.ts`. The plugin is not patched |
| OpenAPI validity check | ecosystem (test only) | `@hyperjump/json-schema` (the official OpenAPI 3.1 `schema-base` dialect) and `@readme/openapi-parser` (resolves every `$ref`) validate the served document in the API tests |
| Ids and versions | native | `t.Integer` with `minimum`/`maximum` (1 to `Number.MAX_SAFE_INTEGER` for the `bigint` ids read as numbers, 1 to 2147483647 for `version`); Elysia coerces path params to integers and refuses the rest with 422 |
| Response checking | native + small custom mapping | A `response` schema per status on every route; Elysia validates each response. Its `VALIDATION` error with `type: 'response'` is mapped to 500 in `onError` (Elysia's default would be 422) |
| JSON-only bodies | native | `parse: 'json'` on each route that takes a body (a group-wide `guard` also rejected the empty bodies of DELETE and sign-out) |
| Priority values | native (ecosystem + framework) | Drizzle `pgEnum` with database default `normal`; Elysia `t.UnionEnum` with `default: undefined`. UnionEnum otherwise sets its first value as the default, and Elysia fills defaults into request bodies, so every change would have reset the priority |
| Safe concurrent migrations | custom | `pg_advisory_lock` on a one-connection client before Drizzle's migrator, which reads applied migrations outside its transaction |
| Title rules (1–200 characters, no line breaks) | native format + shared rule | A TypeBox format registered through Elysia's `elysia/type-system` `FormatRegistry`, so it runs with request validation; the rule itself (`src/shared/title.ts`, also used by the browser) counts graphemes with `Intl.Segmenter`, since TypeBox's `maxLength` counts UTF-16 units |
| Competing edits | native (ecosystem) | A `version` column and one conditional Drizzle `update … where id and version`; no row back means gone (404) or changed (409 with the current todo) |
| No duplicate adds | native (ecosystem) | A unique `request_id` and Drizzle `onConflictDoNothing({ target })`; a repeat reads back the first row |
| Busy projects can't be deleted | native (database) | Foreign key `ON DELETE RESTRICT` (Drizzle `references`), with a count first for the message |
| Database outage | native client + custom mapping | Bun's Postgres client fails fast and reconnects by itself; `onError` maps its connection error codes to 503 |
| Readiness | custom | `GET /api/health/ready` compares `drizzle.__drizzle_migrations` with Drizzle's `readMigrationFiles`; Elysia has no health-check facility |
| Focus after actions | native (library) + small custom hook | React refs and effects; `useFocusAfterRender` (`src/web/focus.ts`) focuses a selector once React has rendered, for controls that disappear (closed editor, deleted row) |
| Announcements and error ties | native (platform) | ARIA: one `role="status"` line for outcomes, `role="alert"` per error, `aria-describedby` + `aria-invalid` on the field |
| Layout 320–1440 px, 200% zoom | native (library) | Tailwind CSS v4 (`@tailwindcss/vite`) utilities: a grid shell, flex-wrap rows, `[overflow-wrap:anywhere]`; the phone sidebar is a shadcn Sheet |
| Accessibility check | ecosystem | `@axe-core/playwright` in the browser tests |
| Screenshots | ecosystem | A separate Playwright config (`playwright.screenshots.config.ts`), run by `bun run screenshots` |
| Configuration | native | Bun loads `.env`; `DATABASE_URL` and `PORT` from the environment |
| API tests | native | `bun test` with Eden `treaty(app)` against the real app (Elysia's documented pattern) |
| Stopping cleanly | native + two signal handlers | `app.stop()` and closing the Postgres client on SIGINT/SIGTERM — `src/server/index.ts` |
| Showing a failed Add | plain React | the server's `{error}` message in a `role="alert"` paragraph |
| Browser tests | ecosystem | Playwright, driving the UI by accessible names against the production build |
| Disposable test databases | custom | `tests/support/test-db.ts` creates and migrates `todo_elysia_t_*` and drops it; no ecosystem tool does this. `migrateUpTo` applies only the first N migrations (a database as an older release left it) by giving Drizzle's migrator a copy of the journal cut short |
| Taking the database away in tests | custom | `tests/support/db-proxy.ts`, a `node:net` TCP proxy in front of PostgreSQL that can stop and start; stopping the shared server would also stop the real database |
| Free ports for browser tests | custom | `freePort()` asks the OS for one (`listen(0)`); `global-setup.ts` passes the URL to Playwright through `E2E_BASE_URL` |
| Starting/stopping the server in browser tests | custom | `tests/e2e/server.ts`: the restart scenario needs to stop and restart the real server, which Playwright's `webServer` can't do mid-test |
| Look and components (change 06) | ecosystem (shadcn/ui on Tailwind CSS) | `shadcn add` copies Button, Badge, Checkbox, DropdownMenu, Sheet, Input, NativeSelect and Separator into `src/web/components/ui/` (committed, owned by the app); they use Radix primitives (`radix-ui`), `lucide-react` icons and shadcn's `cn` class merger. Setup in `components.json`; theme variables in `src/web/styles.css` |
| Task actions menu, sub-menus, radio items | ecosystem (Radix via shadcn DropdownMenu) | menu roles, arrow keys, Escape, focus return; the app only prevents focus return when Rename opens the editor |
| Phone sidebar | ecosystem (Radix Dialog via shadcn Sheet) | focus trap, Escape, focus return |
| Select and Done checkboxes | ecosystem (Radix via shadcn Checkbox) | `role="checkbox"`, Space to toggle |
| Priority badge | ecosystem + small custom | shadcn `badgeVariants` on a `<button>`; the cycle and colours are ours |
| Views and addresses | custom (browser) + native (server) | `useView` (`src/web/view.ts`, History API); the server answers `/`, `/my-tasks`, `/projects` and `/projects/:id` with the built `index.html` (themed from the cookie) through Elysia routes; `@elysiajs/static` serves the assets only |
| Drag and drop to the sidebar | native (platform) | the HTML drag-and-drop API; keyboard route is the Move to menu |
| Stars (per person) | native (framework + ecosystem) | Elysia routes with `t` schemas; Drizzle table `project_stars` (composite primary key, cascading foreign keys), `onConflictDoNothing` for a repeated star, `leftJoin` for `starred`/`starredAt` |
| Moving several at once | native (ecosystem) | one Drizzle transaction; `tx.rollback()` when any todo is gone, so all move or none |
| Light / dark theme | ecosystem + small custom | shadcn's `.dark` variables and Tailwind's `dark:` variant; the choice is a Radix radio group in the account menu, kept in a `theme` cookie; Elysia's page route reads the cookie and renders `class="dark"` into `index.html` (no flash); a two-line head script covers the Vite dev server |
| Reduced motion | native (platform) | one `prefers-reduced-motion` rule in `styles.css` cuts every transition and animation |
| Field types (change 07) | custom | one registry, `src/shared/field-types.ts`, shared by server and browser: SQL type and CHECK, `parse` (typed, pasted, imported, API values alike), `format`, `excel`, `jsonSchema` and filter operators per type, plus type inference for imports. No library covers Indian number grouping, DD/MM dates and kept-but-flagged values together. Numbers are refused rather than rewritten or rounded (a leading `+`, space-grouped digits, leading zeros, more than 15 significant digits) |
| Modules and user tables | native (ecosystem + database) + custom DDL | a PostgreSQL schema per module and a real table per table; metadata in Drizzle tables (migration 0005); the DDL is built with Drizzle `sql` and `sql.identifier` from metadata, never request text — `src/server/tables/ddl.ts` |
| Safe schema changes | native (database) + custom | transactional DDL and `pg_advisory_xact_lock`; a rehearsal runs the change and `tx.rollback()`s it to report what converts; values that don't are kept in `flagged_values` |
| Record routes for every table | native routes + custom queries | one generic set, `/api/data/:module/:table[/:id]`, with Elysia `t` for the request shape and the registry for each value. Per-table Elysia routes were rejected: Elysia can't remove a route when a table changes |
| Per-table API document | official plugin + custom | the generic routes are hidden (`detail.hide`); the document hook adds each table's paths and `…Values/…Input/…Changes` components from metadata on every request — `src/server/tables/openapi.ts` |
| Grid column order, visibility, sizing | ecosystem | TanStack Table v8 (headless) |
| Grid row virtualisation | ecosystem | TanStack Virtual |
| Grid keyboard, range selection, copy/paste, undo, autosave, conflicts | custom | the WAI-ARIA grid pattern by hand in `src/web/tables/Grid.tsx`; no headless grid library does keyboard editing, TSV paste and per-record save queues with versions |
| Excel and CSV read/write | ecosystem | SheetJS Community Edition 0.20.3 from the SheetJS CDN tarball, loaded on demand; dates written as Excel day numbers so no time zone shifts them. Read with `raw` (CSV cells stay text as written) and `cellNF` (a percent-formatted cell becomes the percentage it shows); CSV is written by our own `csvOf` with each type's exact `csv` text |
| Dates in the tables client | native + one option | Eden `treaty<App>(origin, { parseDate: false })`, so a Text cell that looks like a date stays text |
| Form, dialogs, pickers | ecosystem (shadcn/ui) | Sheet, AlertDialog, Popover, Command, Tabs, RadioGroup, Switch, Textarea; the per-type composition is ours — `src/web/tables/cells.tsx` |
| Comments, history, files | native (ecosystem) | Drizzle tables; files as `bytea` through Elysia's `t.File` |
| Reading request bodies without rounding | custom (a route `parse` function) | Elysia's JSON parser turns every number into a JavaScript number (about 15 significant digits). The table routes use `exactJson` (`src/server/tables/exact-json.ts`): a number literal with more digits is kept as its text, then parsed by the column's type |
| Date & time on the viewer's clock | native (platform) + small custom | `Intl.DateTimeFormat` (`timeZone`, `formatToParts`) reads and shows wall-clock time in a zone; the registry's display zone is the browser's own, and the server sets UTC. Converting a wall clock to an instant is a three-step fixed point in the registry; no date library |
| No NUL in table requests | native (framework) + one check | a local Elysia `onBeforeHandle` on the table routes walks params, query and body; PostgreSQL can't store NUL |
| Focus back to the form's opener | ecosystem (Radix via shadcn Sheet) + small custom | the Sheet opens from state, so Radix has no trigger to return to; `onCloseAutoFocus` focuses the remembered opener |
| Asking before discarding form edits | ecosystem (shadcn AlertDialog) | Keep editing / Discard changes |
| Choice picker keys | ecosystem (cmdk via shadcn Command) + small custom | cmdk's `defaultValue` highlights the current value; the picker stops its Enter from reaching the grid; keys typed before it has focus become its search |
