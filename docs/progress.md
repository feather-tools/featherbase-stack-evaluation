# Progress

## Before change 02 — real data (2026-09-29)

The real database (`db.env`) was empty and unmigrated. Migrated it with change
01's migration, started the production build against it and, through the UI,
added six todos, marked two done, renamed one ("Buy groceries" → "Buy
groceries for the week") and deleted one ("Water the plants"). One title is 224
characters long, pasted as a real note might be; change 04's title rule must
list it, not change it. Five todos remain (ids 1, 3, 4, 5, 6). Each change
compares them against this baseline.

## Change 02 — users (commit b8e9e5f)

**Built.** Sign up, sign in and sign out; every todo route needs a session
(401 `{"error": "Sign in first"}` otherwise); each todo shows "Created by" and
"Last changed by" (emails). Migration 0001 adds `users`, `sessions` and two
nullable columns on `todos`; the real database's five todos are byte-for-byte
unchanged after it and show no creator.

**Decisions.**
- Elysia has no authentication or session store. Its docs recommend Better
  Auth, mounted as a separate handler. I used Elysia's own cookie and macro
  facilities with `Bun.password` and a small sessions table instead, so the
  auth routes stay inside Elysia's schemas, Eden types and (change 03) the
  OpenAPI contract. Rationale is in the change's design.md.
- The cookie holds a random token; the database stores only its SHA-256.
- Browser tests now pick free ports (change 01 used fixed 8113/8114, which
  ENGINEERING.md forbids).
- The spec commit f7d4f6c had replaced the README's application section
  (setup, commands, API) with the shared overview; I restored it, updated for
  accounts. Its "Validate the documents" block said `npm ci`, but there is no
  npm lockfile, so it now says `bun install --frozen-lockfile`.

**Spec gaps logged:** password rules, how a person is shown, whether adding
counts as a change, sign-out has no scenario, how long a sign-in lasts.

**Surprises.**
- An Elysia macro can declare a `cookie` schema, but inside its `resolve` the
  cookie's value is still typed `unknown`; I narrowed it by hand.
- A plugin used twice (`auth(db)` in two places) would register its routes
  twice, so the guard (macro only) and the auth routes are separate plugins.
- Eden reads the response body before handing you `response`, so cloning it
  afterwards gives an empty body. The first version of *Look for my password*
  passed even when I broke it on purpose. The checklist's "break it" step
  caught this; the test now checks what Eden parsed.

## Change 03 — priority and API contracts (commit 110cc2b)

**Built.** Priority (low / normal / high) on todos, set when adding or from
each row; existing todos become normal. The API is published as OpenAPI
3.1.2 at `/api/openapi/json` (browsable at `/api/openapi`), generated from the
same route schemas that check every request and response and that type the
browser through Eden. A response breaking its schema becomes a 500.
Migrations are repeatable, retryable (one transaction) and safe to run twice
at once (advisory lock). The real database's todos are unchanged apart from
priority `normal`; a second migration run changed nothing.

**Decisions.**
- One contract source: the Elysia `t` schemas. No separate OpenAPI file to
  keep in sync. Renaming a response field on the server fails the browser's
  `tsc` (checked while breaking things on purpose).
- Shared shapes are Elysia `.model()`s, so the document names them.
- JSON-only bodies with Elysia's own `parse: 'json'`, per route: a
  group-wide guard also rejected DELETE and sign-out, which have no body.

**Spec gaps logged:** where the document lives; the "bad response" scenario
needs an injected fault; choosing a priority when adding; priority doesn't
reorder; simultaneous migration runs.

**Surprises.**
- Elysia maps a response that fails its schema to **422**, as if the client
  were at fault; it had to be mapped to 500 by checking
  `error.type === 'response'`.
- `t.UnionEnum` puts its *first* value in the schema as `default`, so the
  document claimed priority defaults to low. An explicit `default: 'normal'`
  fixes it.
- Without `parse`, Elysia also accepts form-encoded and multipart bodies and
  documents all three content types.
- Drizzle's migrator reads the last applied migration *outside* its
  transaction, so concurrent runs can apply the same migration twice. The
  test failed without the lock.

## Change 04 — projects and reliable editing (commit ae67daf)

**Built.** Projects (create, rename, delete, refused while busy), moving
todos, viewing by project with filters and counts. Title rules for todos and
projects (1–200 user-perceived characters, no line breaks); the real
database's 224-character note is listed under "Titles to fix", unchanged.
Renames are version-checked (409 with the current todo, "Save mine anyway",
404 when deleted). Adds carry a request id, so a retry after a lost reply
can't duplicate. Retry keeps the text after a failed save. A database outage
answers 503 and the app recovers by itself; `/api/health/ready` reports
reachable-and-migrated. The real database's five todos are unchanged (no
project, version 1) and it reports ready.

**Decisions.**
- The title rule is a TypeBox format registered through Elysia's own
  `elysia/type-system`, so it is part of each route's schema. The rule
  itself (grapheme counting with `Intl.Segmenter`) is shared with the
  browser.
- Only renames are version-checked; done / priority / project clicks are
  last-write-wins, so a quick double click can't conflict with itself. A
  repeat of a change already applied answers 200, which makes a retried
  rename after a lost reply succeed.
- Outages are tested through a TCP proxy in front of PostgreSQL, not by
  stopping the shared server, which also holds the real database.

**Found and fixed from change 03.** Elysia fills schema defaults into
request bodies. The priority schema had `default: 'normal'` (and
`t.UnionEnum` adds its first value as a default when you give none), so
every PATCH without a priority, such as ticking Done, reset it to normal.
Change 03's tests set priority last, so they never saw it. Now
`default: undefined`, with a regression test.

**Spec gaps logged:** what counts as a character; which line breaks; how
bad titles are listed; which edits compete; project name uniqueness and
competing project renames; where a new todo goes in a project view;
readiness address; deleting a changed todo.

**Surprises.**
- Eden doesn't throw when the connection fails: it returns status **503**
  with no `response`, the same status the server uses for "database
  unavailable". The browser tells them apart by the missing response.
- Bun's Postgres client fails fast (`ERR_POSTGRES_CONNECTION_CLOSED`) while
  the database is gone and reconnects by itself afterwards, so no pool
  handling was needed.
- Spreading a shared `{ 400: 'Error', … } as const` into route `response`
  maps turned the status keys into strings for Elysia's types; they are
  written out per route instead.
- Test cleanup: `DROP DATABASE … WITH (FORCE)` intermittently failed with
  "permission denied to terminate process", presumably a background
  connection owned by another role. This left three test databases and
  showed up as a nameless bun test failure. Drops now retry briefly.

## Change 05 — everyday usability (commit 1da299a)

**Built.** Keyboard-only use with focus placed after every action (the
Rename button after a rename, the next todo after a delete, the new-todo
field after an add) and a visible outline. A status line that only ever
shows the latest outcome. Errors next to and tied to their field, each
announced from one live region. Rows that wrap from 320 to 1440 pixels, and
at 200% zoom (tested as the halved width), with long titles and project
names. An axe-core scan with no violations. Screenshots in
`docs/screenshots/`. Browser only; the real data is unchanged.

**Decisions.**
- No UI library: native controls, ARIA attributes, CSS, and one small
  focus hook for controls that disappear.
- Row controls keep their fixed names (ENGINEERING.md) and are *described*
  by the todo's title, so a screen reader says which todo a Rename is for.
- Retry shows only for failures that might succeed if sent again; a title
  the server rejects needs editing instead.
- Screenshots come from a separate command, so `bun run test` never
  rewrites committed files.

**Spec gaps logged:** where "Saved / Saving" come from, errors without a
field, focus after delete, 200% zoom as half width, what "announced once"
means.

**Surprises.**
- The layout test caught a 2,000-pixel sideways scroll that no screenshot
  showed. After deleting a todo with a 200-character title, the status line
  "Deleted “WWW…”" was one unbreakable word.
- `AxeBuilder` refuses pages made with `browser.newPage()`; it needs a
  page from `browser.newContext()`.
- An always-present but empty status line broke change 01's "loading
  disappears" check, which asked for *no* status region. Hiding the empty line
  would also hide it from screen readers, so the check now looks for the
  loading text instead.
- Nothing framework-specific was hard here: Elysia and Eden aren't involved
  in browser behaviour.
