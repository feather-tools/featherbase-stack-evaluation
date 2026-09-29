# Design

## Context

Change 02 left every route with `t` request schemas and Eden-typed browser
calls, but no response schemas and no published document. This change adds a
priority to todos (the first migration that changes existing rows' shape),
publishes the API as OpenAPI 3.1, checks every response, and makes the
migration step safe to repeat or run twice at once.

## Decisions

### One contract: Elysia's route schemas

The contract is the `t` schemas on each route: request (`body`, `params`,
`cookie`) and one response schema per status code. From that single source:

| Consumer | How it gets the contract | Native / custom |
|---|---|---|
| OpenAPI 3.1 document | `@elysiajs/openapi` generates it at `/api/openapi/json`, with a Scalar UI at `/api/openapi` | native (official plugin) |
| Request checking | Elysia validates body, params and cookie before the handler runs; failures → 422 `{error}` | native |
| Response checking | Elysia validates each response against the schema for its status; a mismatch raises `VALIDATION` with `type: 'response'`, which `onError` turns into 500 `{error: "Something went wrong"}` and logs | native check, custom status mapping |
| Browser types | Eden Treaty `treaty<App>()` reads the same schemas through the `App` type; changing a response schema breaks `tsc` for the browser | native |

The response schemas also strip fields that aren't in them (Elysia's
normalization), so a column added to a query can't leak by accident.

Shared shapes (`Todo`, `User`, `Error`, `Priority`) live in
`src/server/contract.ts` and are registered with Elysia's `.model()`, so the
OpenAPI document names them under `components.schemas`.

Every route documents its error statuses with the `Error` shape:
400 (malformed JSON), 401 (not signed in), 404 (no such todo), 409 (email
taken), 422 (bad input), 500 (server error). That is how a client "tells a
bad request from a missing todo from a server error". The session cookie is
declared as an `apiKey` security scheme in the cookie `session`.

Bodies are JSON only (`parse: 'json'` on the app): Elysia would otherwise
also accept form-encoded and multipart bodies, which the contract doesn't
describe.

### Priority

- Postgres enum `priority` (`low`, `normal`, `high`) via Drizzle `pgEnum`;
  column `todos.priority NOT NULL DEFAULT 'normal'`. Adding a column with a
  constant default fills every existing row with `normal` without rewriting
  anything else, so titles, done states, creators, timestamps and order are
  untouched.
- API: optional `priority` on add (missing → `normal`) and on change. Anything
  else → 422 "Priority must be low, normal or high".
- *Corrected in change 04:* the request schema first carried
  `default: 'normal'`. Elysia fills schema defaults into request bodies, so
  every change without a priority (ticking Done, renaming) reset it to
  normal. The schema now has `default: undefined`; a missing priority on add
  gets the database default.
- UI: a "Priority" select on each row (Low / Normal / High), and a "New todo
  priority" select next to the new-todo field, set to Normal. Changing it saves
  at once, like ticking Done, and goes back if saving fails. High is shown in
  bold. Priority never reorders the list.

### Migrations

`bun run db:migrate` (Drizzle's migrator over the committed SQL in `drizzle/`)
is the only thing that changes the schema; `bun run start` never does.

- **Repeatable.** Drizzle records each applied migration in
  `drizzle.__drizzle_migrations`; a second run finds nothing pending and
  changes nothing.
- **Retryable.** Drizzle applies all pending migrations in one transaction
  (checked in `drizzle-orm/pg-core/dialect.js`), so a failed run leaves the
  database as it was and can simply be run again after the cause is fixed.
- **Safe to run twice at once.** Drizzle reads the last applied migration
  before its transaction, so two concurrent runs could both apply the same
  one. `migrate.ts` takes a PostgreSQL advisory lock
  (`pg_advisory_lock`) on a single-connection client first; the second run
  waits, then finds nothing pending. Custom: ~5 lines, no Drizzle option does
  this.

### Corrected after verification (2026-09-29)

An independent verifier found the served document wasn't valid OpenAPI 3.1,
and that the *bad response* test passed without the response contract.

- **What `@elysiajs/openapi` 1.4.16 got wrong**, each checked in its source:
  `.model()` stamps `$id: "#/components/schemas/Todo"` on every model and on
  each copy nested in another (JSON Schema 2020-12 forbids a fragment in
  `$id`); `t.Ref('Todo')` inside `t.Array` stays a bare `$ref: "Todo"` that
  resolves to nothing (the plugin expands only top-level names); nullable
  fields carry OpenAPI 3.0's `nullable: true` beside 3.1's
  `type: [..., "null"]`; a `t.Void()` 204 becomes `content: {type: "void"}`.
  In production the static plugin's routes (`""`, `/*`) were listed too.
- **Fixed with the plugin's own option** where it has one:
  `exclude.paths` keeps everything outside `/api/` out of the document.
- **Repaired, not patched**, where it has none: `src/server/api-docs.ts`
  wraps the plugin with a local `onAfterHandle` that returns a repaired copy
  of the document (drops `$id` and `nullable`, expands bare component refs,
  removes the fake 204 `content`). `node_modules` is untouched. Writing the
  full pointer in `t.Ref('#/components/schemas/Todo')` also fixes the ref and
  still validates, but Eden then types the list as `unknown[]`, so it was
  rejected.
- **Checked by two validators** in the API tests: Hyperjump's JSON Schema
  (the official OpenAPI 3.1 `schema-base` dialect, which checks every Schema
  Object against 2020-12) and `@readme/openapi-parser` (the maintained
  swagger-parser, which also resolves every `$ref`). The test serves the
  document the production way, with a UI folder mounted
  (`createServer` in `src/server/server.ts`, also used by `index.ts`).
- **The bad response test** blanked a title in the database, but the list
  code crashed on it in `titleProblem()` before any response existed, so the
  500 came from the crash. The list now leaves a non-text title for the
  contract to refuse, and the test asserts the contract's own log line
  (`Response broke the contract at /0/title: Expected string`). Removing the
  list's `200` schema makes it fail, as does restoring the crash.
- **Auth routes document 503** as the other routes do; they already answered
  it when the database was down.

## Trade-offs

- **Postgres enum vs. text + check.** An enum is what Drizzle models natively
  and what OpenAPI shows; adding a value later needs `ALTER TYPE … ADD VALUE`,
  which is fine.
- **Response checking costs a little per response.** Worth it: the spec asks
  for it, and it doubles as a guard against leaking columns.
- **The OpenAPI document is generated, not committed.** A committed copy
  would need a check that it matches; generating it from the running app means
  it can't drift. Clients read it from the server.

## Built beyond the spec

- A Scalar UI for the document at `/api/openapi` (comes with the plugin).
  Polish.
- A "New todo priority" select when adding (the spec implies a choice when it
  says "without choosing one"). Polish.
- High priority shown in bold. Polish.
- Bodies must be JSON (`parse: 'json'`). Polish; it keeps the contract honest.
- The advisory lock for concurrent migration runs. The spec asks for "running
  it again changes nothing"; two runs at the same moment is an extension of
  that.
- A test that a failed migration run rolls back and can be retried
  (*Upgrades keep existing data* requirement text; no scenario).
- The document repair in `api-docs.ts` (see *Corrected after verification*):
  needed for a valid document, not asked for by name.
