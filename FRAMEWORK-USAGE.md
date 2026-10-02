# Framework usage (planned, phase 1)

These are the choices made before any product code. Each row says what is used, where
the guidance came from, and what was rejected. Anything hand-rolled is listed at the
end with its reason. This file is updated as slices land.

Sources read: elysiajs.com/llms.txt and its pages (key concept, best practice,
plugin, life cycle, macro, error handling, extends context, validation, OpenAPI,
unit test, Eden Treaty, the Drizzle and Better Auth integrations, the fullstack dev
server), the official `elysiajs/skills` repository (SKILL.md, patterns/mvc.md,
references and integrations), Bun 1.3 docs (runtime, test runner, SQL), and the
pg-boss docs.

## Versions (as of 2026-10-02)

Bun 1.3.9 · elysia 1.4.30 · @elysiajs/eden 1.4.9 · @elysiajs/openapi 1.4.16 ·
@elysiajs/static 1.4.10 · drizzle-orm 0.45.3 · drizzle-kit 0.31.11 · better-auth 1.7.7 ·
pg 8.23.1 · pg-boss 12.35.1 · xlsx (SheetJS CE) 0.20.3 from cdn.sheetjs.com ·
libphonenumber-js 1.13.14 · decimal.js 10.6.0 · @date-fns/tz 1.5.0 ·
fastest-levenshtein 1.0.16 · react 19 · vite 8 · tailwindcss 4 · shadcn/ui (CLI) ·
@tanstack/react-query 5 · @tanstack/react-router 1 · @playwright/test 1.63.0.
One package.json at the root, so the server and the browser share one `elysia` version
(Eden needs them to match).

## Server

| Concern | Choice | Guidance followed | Rejected, and why |
|---|---|---|---|
| Routing and controllers | One Elysia instance per feature, composed with `.use()`; method chaining throughout; inline handlers that destructure context and call a module function | Elysia skill "1 Elysia instance = 1 controller"; "don't pass the entire Context"; method chaining is required for types | Controller classes taking `Context` (the skill warns they lose type integrity) |
| Validation | `t` (TypeBox) schemas on every body, query and params. The import's main bodies are named models (`.model({ 'Imports.Choices', 'Imports.PreviewStamp' })`, referenced by name); small bodies stay inline. Every id is a bounded integer (`http/schemas.ts`) | Validation docs; the skill's "Reference Model" | Zod (it works through Standard Schema, but `t` is Elysia's native, fastest path and needs no mapping for OpenAPI) |
| Uploads | `t.File({ maxSize: '50m' })` in a multipart body | Validation docs (File) | Hand-parsing multipart |
| Auth | Better Auth (email and password), mounted with `.mount(auth.handler)`; Drizzle adapter; admin plugin for the app admin role; profile fields as `additionalFields` | Elysia's Better Auth integration page | `@elysiajs/jwt` plus hand-made sessions (more code, and less secure by default); Lucia (deprecated) |
| Signed-in check and permissions | Macros with `resolve`: `signedIn`, `admin`, `table: '<right>'`. Every route declares one (no single `guard`); a technical test walks `app.routes` and fails if any `/api` route answers a request with no session (`test/technical/every-route-needs-sign-in.test.ts`). Note: Elysia validates a body before a macro's `resolve`, so a bad body with no session gets 422, not 401 | Macro docs; the skill: "macro … recommended for authentication, authorization, Role-based Access Check" | Hand-rolled `onBeforeHandle` middleware |
| Errors | Domain error classes registered with `.error({...})`, mapped once in `.onError` to a status and `{ message }`. The same `onError` turns `VALIDATION` into 422 with a readable message, and any unknown error into a generic 500 that never includes SQL, parameters or a stack (logged on the server) | Error handling docs (custom errors) | Returning `status()` from modules (see "Departures" below) |
| API document | `@elysiajs/openapi` at `/api/openapi`, with tags per feature. Better Auth's routes are hidden from it (not merged in yet). Error bodies are not declared per route: every error is `{ message }` | OpenAPI plugin docs | Swagger plugin (superseded by openapi) |
| Typed client | Eden Treaty `treaty<App>()` in the browser and in tests, against the test server's address | Eden docs | Hand-written fetch wrappers; in-process `treaty(app)` in tests (Elysia's `app.handle` takes another path than a listening server; F23 hid there) |
| Eden configuration | **`parseDate: false` on every client.** By default Eden turns any response string that looks like a date (ISO, and also `14/06/2024`) into a `Date`, which would silently change a Text value. Found by the "I change the time zone" test | Eden treaty2 source (`parseDate` option) | The default |
| Static files (production) | `@elysiajs/static` serving Vite's `dist/` | Static plugin docs | Bun fullstack dev server with HTML imports (the brief asks for Vite) |
| Config | `Bun.env`, with `.env` loaded by Bun automatically; one typed `config.ts` validated with `t` at boot | Bun docs (env), Elysia config docs | dotenv (Bun loads `.env` itself) |
| ORM and migrations | Drizzle ORM, with `drizzle-kit generate` and `migrate` for the static schema; `tablesFilter: ['!t_*']` so runtime tables are never touched | Elysia's Drizzle integration | Prisma (no runtime-defined tables); raw SQL everywhere |
| Runtime tables | Drizzle `pgTable` objects built from column metadata; DDL through `sql` with `sql.identifier` | Drizzle docs (dynamic `sql`, identifiers) | String-concatenated SQL |
| Postgres driver | `pg` (node-postgres) under Drizzle; one pool, plus pg-boss's own | pg-boss docs: "the bundled `pg` driver works under the Bun runtime" | Bun.SQL (`drizzle-orm/bun-sql`): newer, and pg-boss and Better Auth are tested most on `pg`. It can be revisited, because pg-boss has a `fromBunSql` adapter |
| Background jobs | pg-boss: queue `import-run` (`retryLimit 0`, 10 s heartbeat, dead letter `import-interrupted`, group concurrency per table, `notify` for LISTEN/NOTIFY wake-ups), jobs sent inside our transaction with `fromDrizzle(tx, sql)`, an hourly `boss.schedule` that removes staged uploads older than 24 hours | pg-boss docs (adapters, queues, heartbeat, dead letter); the brief's "Postgres-backed queue" | BullMQ (Redis); Graphile Worker (no dead letter, a 4-hour crash detection); `@elysiajs/cron` (it would need a second scheduler next to the queue's) |
| Spreadsheets | SheetJS CE 0.20.3 (reads and writes .xlsx and .xls; gives the held value, format and shown text) | SheetJS docs (install from its CDN, since npm stops at 0.18.5) | ExcelJS (.xlsx only); node-xlsx (a wrapper around SheetJS) |
| Phones | libphonenumber-js (`/max` metadata) | — | Hand-made phone rules |
| Exact decimals | Postgres `numeric`, carried as strings; decimal.js for arithmetic in the app | — | JS numbers (they lose digits past 15) |
| Time zones | `@date-fns/tz` (`TZDate`); Bun 1.3.9 has no `Temporal` (checked) | — | Moment-timezone (legacy); the Temporal polyfill (heavier) |
| Name closeness | fastest-levenshtein, as research.md suggests | — | A hand-written Levenshtein |
| Tests | `bun:test` with a preload that creates a throwaway database per run and drops it without force; the app listening on a free local port, reached with Eden Treaty | Elysia unit-test docs; Bun test docs (preload, `--timeout`) | Vitest (Bun's own runner is the stack's) |
| Browser tests | Playwright with `webServer`, a free port and its own database | Playwright docs | — |
| Encrypted test file | officecrypto-tool (dev only) encrypts a real .xlsx | — | A fake OLE container (it wouldn't prove real files are refused) |

## Browser

| Concern | Choice | Rejected |
|---|---|---|
| Build | Vite with the React plugin; `/api` proxied to Elysia in dev | Bun's fullstack dev server (the brief names Vite) |
| UI kit | shadcn/ui on Tailwind CSS v4 (brief) | — |
| Server state | TanStack Query; every query keyed by its full input, so stale replies are dropped | Hand-made fetch state |
| Routing | TanStack Router, code-based routes, with typed search params for the wizard's choices and the Rows to fix filters | React Router (its search params are untyped) |
| Tables | TanStack Table under shadcn's Table | A grid library (no grid editing is in scope) |

## Departures from the framework's guidance, with reasons

- **Modules throw domain errors instead of returning `status()`.** The Elysia MVC note
  prefers `return status(...)` from services. Our modules are also called by the
  pg-boss job, where there is no HTTP. Typed error classes registered with `.error()`
  keep the modules framework-free, and the mapping to statuses stays in one Elysia
  `onError`.
- **Modules are plain functions, not abstract classes with statics.** The MVC note
  prefers classes. Plain exported functions give the same decoupling with less
  ceremony, and each module's `index.ts` is its whole interface.

## Hand-rolled, and why

| What | Why no library or framework part does it |
|---|---|
| File-type sniffing (ZIP, OLE or text) before SheetJS | SheetJS reads any bytes as CSV (spike: a JPEG became a one-cell sheet) |
| Excel serial to wall-clock time, rounded to the millisecond | SheetJS's `cellDates` builds JS Dates in the machine's local time zone. We need the wall-clock time read in the importing person's time zone, rounded to the millisecond (spike-checked). Ours is a dozen lines and tested |
| Excel number-format classifier (percent, currency symbol, decimal places, date and time parts) | SheetJS formats values (SSF) but doesn't describe a format. `SSF.is_date` is reused for dates |
| Type suggestion and the readers per type | This is the spec's own rule set (`tables/reading-cell-values`); no library implements it |
| Destination ranking | The spec's rule, using fastest-levenshtein for the distance |
| Scenario-to-test traceability check | A small script; no tool reads OpenSpec scenarios |
| Liveness tick and sweep for running imports (slice 7) | pg-boss's heartbeat fails a dead worker's job only when a monitor runs, and its `expireInSeconds`/heartbeat states are about the job, not the line the person sees. A 2 s tick on `import_progress.updated_at` and a 5 s sweep (about 20 lines) show a dead import as Interrupted within seconds. pg-boss's dead letter stays as the backstop |
| Attempt counter on an import (slice 7) | pg-boss gives each send a new job id, but the line is ours: `imports.attempt` in the job data stops a late dead-letter message or a woken worker from touching a Run again |
| Plan caches: a 3-entry LRU of parsed workbooks and a per-grid `WeakMap` of column suggestions and readings | Ten lines each. A cache library would add an eviction policy we don't need; the `WeakMap` frees itself with the workbook |
