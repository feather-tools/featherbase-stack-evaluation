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
