# Design

Agreed with the owner on 2026-09-29.

## Context

The first version of the shared todo list: Elysia on Bun serves a JSON API and
the built React (Vite) UI; PostgreSQL stores todos. Later changes need real
migrations (03), typed clients (03), version checks (04) and a generic
framework (06); this change sets up the pieces 03 builds on without building
03's behaviour early.

## Decisions

### Layout: one Bun package, hand-assembled

No official Elysia template includes a Vite React frontend (`bun create elysia`
is server-only), so the project is one package:

- `src/server/` — Elysia app (`app.ts` builds it, `index.ts` listens)
- `src/web/` — React + Vite UI
- `drizzle/` — committed SQL migrations

One package lets the browser import the server's `App` type for Eden Treaty
without workspace setup. Bun is the package manager (`bun.lock`); the npm
lockfile is removed so there is one source of locked dependencies.

### Facilities

| Capability | Choice | Native / custom |
|---|---|---|
| Routes, request validation | Elysia routes with `t` schemas for body and params | native |
| Error responses | Elysia `onError`: validation → 422 `{error}`, missing → 404 `{error}`, anything else → 500 with a generic message, logged server-side | native hook, small custom mapping |
| Database access | Drizzle ORM over Bun's built-in Postgres driver (`drizzle-orm/bun-sql`); parameterized queries | ecosystem (Elysia's documented DB integration) |
| Schema and migrations | `drizzle-kit generate` → committed SQL; `bun run db:migrate` applies them with Drizzle's migrator, never on startup | ecosystem |
| Typed browser client | Eden Treaty (`treaty<App>`) | native |
| Serving the built UI | `@elysiajs/static` over `dist/`, `index.html` at `/`, port 8103 (production only) | native |
| Development | Vite on 5203 proxies `/api` to Elysia (`bun --watch`) on 8103 | native |
| Browser state | React `useState`; the whole list is loaded once, filters and counts derive from it on the client | plain React |
| Tests | `bun test` with Eden `treaty(app)` for API scenarios; Playwright for browser scenarios via the HARNESS accessible names, including a real restart of the production server | ecosystem |
| Test databases | each run creates `todo_elysia_t_<random>`, migrates it and drops it | custom helper (no ecosystem tool does this) |

### API

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/api/todos` | — | 200 todos, newest first | — |
| POST | `/api/todos` | `{title}` | 201 todo | 422 blank title or title containing NUL |
| PATCH | `/api/todos/:id` | `{title?, done?}` | 200 todo | 404, 422 |
| DELETE | `/api/todos/:id` | — | 204 | 404 |

A todo is `{id, title, done, createdAt}`. Every error body is `{error}`; a
malformed JSON body gives 400 and a non-numeric id gives 422. Titles are trimmed on the server; a
title with no non-whitespace character, or with a NUL character (PostgreSQL
text can't store one), fails validation with its own message. The Elysia
`error` function reads `found` (the request body): in production mode that is
the only detail Elysia passes to it.

### Storage

`todos(id bigint identity, title text, done boolean, created_at timestamptz,
updated_at timestamptz)`, listed by `created_at desc, id desc` so renaming or
completing never moves a todo.

## Trade-offs

- **Integer ids**, not UUIDs: simpler now; change 04's uncertain-create
  recovery can add a separate request id.
- **No response schemas yet.** Checking outgoing JSON is change 03's behaviour.
- **Concurrent migrations.** Drizzle's migrator takes no lock; change 03
  requires safe concurrent runs, so it will wrap migration in a Postgres
  advisory lock then. Not needed here.
- **Configuration.** `DATABASE_URL` comes from the environment or a git-ignored
  `.env` (Bun loads it automatically). Tests never use the real database.
- **No live updates.** Other people's changes appear on reload (spec).

## Built beyond the spec

Things no scenario asks for, built because the engineering rules or the
running app need them:

- The HTTP API itself and its shape (ENGINEERING.md requires documented HTTP
  operations).
- 404 for a missing todo on rename, complete or delete (not tested: no
  scenario covers it).
- Stopping cleanly on SIGINT/SIGTERM (closes the listener and the database
  client). The *Keep my todos — restart* browser test stops and restarts the
  real server; the separate operations spec that tested this was withdrawn.
- The list opens on the All filter (stated in the proposal, no scenario).
- The rename field takes focus when it opens, so typing and Escape work
  straight after choosing Rename or double-clicking.
- Ticking Done shows at once, before the server replies; if the save fails the
  tick goes back. Needed so a todo "leaves the view straight away" (*Counts
  follow my changes*).
- One add at a time: Add is unavailable, and Enter does nothing, until the
  server has answered the add in progress. Pressing Enter twice quickly must
  not create two todos (tested under *Scenario: Add*).
- A failed Add keeps the typed text; its message clears as soon as you type.
- The filter buttons tell screen readers which one is selected
  (`aria-pressed`).
- API error details: every error, including unknown routes, is JSON
  `{error}`. Validation messages say what is wrong: "Title is required",
  "Title must be text", "Title can't be blank", the NUL message, "Done must
  be true or false"; a malformed JSON body gives 400 and a non-numeric id
  422 "Invalid request". Not tested: no scenario covers them.
- The server logs the cause of an unexpected error (never the failed query
  or its parameters).
- One test beyond the scenarios: *Errors don't reveal internals* is also
  checked for a database failure (the API test "Requirement: a database
  failure shows nothing about the database"), since the NUL scenario alone
  does not exercise the generic 500 path.
- Two tests are named after spec sentences rather than scenarios, at the
  owner's request: "The list is shared: changes made elsewhere appear when I
  reload" and the Open-filter case of *Nothing done yet*.

## Known gaps (left for later changes)

- While the list is loading, and when loading fails, the page shows "No todos
  yet". Awaiting the owner's decision on whether this goes into the spec.
- Rename's Save can be submitted twice quickly; both requests save the same
  title, so the result is the same.

- A failed Add shows the server's message (*A title the database can't
  store* requires it). Other failed saves (rename, complete, delete) show no
  message: the list stays as it was last confirmed, and a failed rename
  leaves the editor open. Failure feedback and retry are specified in changes
  04 and 05.
- ENGINEERING.md's Setup rule (the README works on a fresh checkout) is
  verified by running the README's commands in a fresh clone, not by an
  automated test: that test would have to run the whole suite from inside
  itself.
