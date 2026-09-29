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
