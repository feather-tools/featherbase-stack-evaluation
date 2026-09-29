# Progress

One entry per change, written after its commit.

## Change 02 — Users (commit 17a79e2, 2026-09-29)

**Built.** Sign up, sign in and sign out with email and password; every todo
endpoint requires sign-in; each todo shows "Created by" and "Last changed
by" (emails); todos from before accounts show neither. Encore's
`authHandler` + `Gateway` read a typed `Cookie<"session">`; hashing (Node
`scrypt`) and the session table are hand-rolled because Encore has neither.
Accounts live in the `todo` service and database, since attribution joins
them and change 03 migrates one real database.

**Change 01 leftovers, folded in.** "Built beyond the spec" in 01's
design.md now lists field clearing after add, rename autofocus and opening
on All. A browser test ("A database failure shows nothing about the
database") renames the `todos` table through a superuser connection and
fails if the hiding middleware is removed (checked by removing it). Filter
views are pinned both ways. The request said "marking a todo done in the
Done view"; a done todo can only be marked *not* done there, so I read it
as "a changed todo leaves the current view at once" and tested Open→done
and Done→not done.

**Spec gaps logged** (docs/spec-changes-for-upstream.md, items 5–8):
password/email rules (chose: valid email, 8+ characters, case-insensitive),
"last changed by" for a new todo (chose: its creator), no sign-out
scenario (tested anyway), session lifetime (chose: 30 days).

**Surprising about Encore.**
- Direct calls to an endpoint in `encore test` skip the runtime entirely: no
  request validation, no auth check, no middleware. A NUL title went
  straight to Postgres. Calls through `~encore/clients` do run it, but drop
  response cookies, and an in-process caller only ever sees Encore's generic
  "internal" message, so neither shows whether the middleware ran. Hence an
  HTTP-level test for it.
- The test database role can't run DDL; the e2e namespace's superuser can
  (`encore db conn-uri --superuser`).
- `encore run`'s hot reload did not apply a new migration; a restart did.
- The generated client parses every typed response as JSON, so a response
  holding only a cookie (sign-out) threw; sign-out now also returns
  `{ "signedOut": true }`.
- Encore's parser reads browser `.ts` files too: on a fresh clone, a `.ts`
  file importing the not-yet-generated client broke `encore gen client`.
  `npm run gen` now writes a placeholder first. `~encore/auth` types come
  from `encore.gen/`, which only `encore run`/`test` or `encore gen wrappers`
  write, so `gen` runs `encore gen wrappers` too. Both were caught only by
  the fresh-clone check.
- `typeof todo.create` on a service client is rejected by Encore's parser
  ("invalid service client usage").

**Encore's agent tooling.**
- Helped: `call_endpoint` + `get_trace_spans` found the missing-migration
  500 in one step (the trace shows the failing SQL and error, which the
  response rightly hides). `query_database` confirmed passwords are stored
  only as scrypt hashes and showed `schema_migrations`. `search_docs` /
  `get_docs` found the typed `Cookie` support in auth params and responses.
- Didn't: once an auth handler exists, `call_endpoint` fails with "encode
  auth params: invalid payload" unless `auth_payload` is passed (even `{}`),
  and its `payload` is the flat body, not `{ "body": … }`. `get_docs`
  returned 404 for the TypeScript self-hosting pages
  (`/docs/ts/self-host/*`), and `search_docs` found nothing for
  "self-host docker database migrations"; I read `llms-full.txt` instead.
  The encore-auth skill's cookie example parses a raw `Cookie` header; the
  docs' typed `Cookie<"name">` is simpler. The Playwright MCP writes
  snapshots into the repo (`.playwright-mcp/`, now ignored).

**Checklist.** 1 fresh copy: pass after the two `gen` fixes. 2 dev UI: signed
in and added a todo at :5202. 3 production start: none yet (change 03).
4 scenarios: all tested by name; walked sign-in, wrong password, email
taken, sign-out, add in a real browser. 5 broke four (middleware, auth on
list, last changer, taken message): each test failed. 6 bad input: 4xx, no
internals. 7 double submit: one sign-up (new test). 8 real data: not yet
(no production start; `db.env` untouched and empty). 9 records: done.
10 cleanup: temp copies and their containers removed.

## Change 03 — Priority and API contracts (commit 90d77fa, 2026-09-29)

**Built.** Priority (low/normal/high, default normal; migration 3 makes
existing todos normal). An OpenAPI 3.1 contract served at `/openapi.json`,
enforced both ways: Encore's own request validation, plus a middleware that
validates every typed response with Ajv and turns a mismatch into a logged
500. A production start (`npm run build:prod` → `encore build docker`;
`npm start` runs the image with an infra config written from
`DATABASE_URL`) and a separate `npm run migrate`. The real database
(`db.env`) is migrated and holds a user and todos added through the
production start: some done, one renamed, one deleted, one high
(docs/real-data.md).

**Decisions.** The contract is Encore's generated document plus a
finishing script with a table of what Encore can't know (auth, errors,
cookies, validation rules); committed so it is identical in every clone,
and `npm run check` fails when it is stale. Requests stay open (unknown
fields ignored, as Encore does); responses are strict. The migration
runner is custom but uses Encore's files and Encore's `schema_migrations`
table; I chose it over golang-migrate because a failed golang-migrate run
leaves the database "dirty" until forced by hand, and the spec asks for a
plain retry. Browser types still come from `encore gen client` (the same
app model as the document); `check` regenerates it first, so a server field
rename fails the browser's type check (verified).

**Spec gaps logged** (items 9–11): choosing a priority when adding (yes),
unknown request fields (ignored; responses strict), "upgraded" means
migrate, then start.

**Surprising about Encore.**
- `encore gen client --lang=openapi` is experimental and emits OpenAPI
  3.0.0 with `T | null` encoded as `anyOf [T, nullable boolean]`, no
  security, one generic error, no validators, and the local app id in the
  title. Literal unions do become proper enums.
- The self-hosted image doesn't run migrations on start, and Encore has no
  migrate command for self-hosting.
- `encore build docker` hangs forever inside a `git worktree` (the CLI
  spins in `cmdutil.WorkspaceRoot`; found with `sample`). It works in an
  ordinary clone, so production checks run from temp clones.
- The infra-config schema says only passwords can come from the
  environment; host, user and database name are fixed strings, so the start
  script writes the file at start time. `--skip-config` builds need
  `hosted_services`, `hosted_gateways` and `cors: {}` in that file, none of
  which are in the published schema; without `cors` the runtime refuses to
  start ("missing CORS configuration for gateway").
- The hiding middleware also hid causes from the production logs; it now
  logs the original error first.
- JSON imports (`with { type: "json" }`) bundle fine; Node's type stripping
  needs explicit `.ts` import extensions for the scripts.

**Encore's agent tooling.**
- Helped: `call_endpoint`/traces for the new endpoints; `search_docs` for
  cookies.
- Didn't: `query_database` is read-only (no DDL, not even `INSERT`), so
  breaking the dev database on purpose went through `encore db conn-uri
  --superuser` + `psql`. No MCP tool or skill covers self-hosting,
  `encore build docker` or infra config; `get_docs` 404s on those pages and
  the answers came from `llms-full.txt`, the published JSON schema and
  probing the image. `get_metadata` wasn't needed: the source was faster.

**Checklist.** 1 fresh copy: pass (after fixing three lint errors the first
run caught). 2 dev UI: signed in, added "Call Sam" (normal), set a todo
High, reloaded. 3 production start: built from a clone, migrated a
throwaway database twice (second a no-op), started on a free port, walked
the README's API flow with curl, UI and `/openapi.json` served, clean
shutdown. 4 scenarios: all tested by name; priority walked in a real
browser. 5 broke four (no response check, wrong migration default, any
priority accepted, server field rename): each caught. 6 bad input: 4xx.
7 one action, one effect: unchanged (priority is a single select event).
8 real data: migrated, identical to the baseline. 9 records: done.
10 cleanup: temp copies, their containers and throwaway databases removed.
