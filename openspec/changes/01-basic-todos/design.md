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
| Serving the built UI | `@elysiajs/static` over `dist/` with `indexHTML` fallback, port 8103 | native |
| Development | Vite on 5203 proxies `/api` to Elysia (`bun --watch`) on 8103 | native |
| Browser state | React `useState`; the whole list is loaded once, filters and counts derive from it on the client | plain React |
| Tests | `bun test` with Eden `treaty(app)` for API scenarios; Playwright for browser scenarios via the HARNESS accessible names, including a real restart of the production server | ecosystem |
| Test databases | each run creates `todo_elysia_t_<random>`, migrates it and drops it | custom helper (no ecosystem tool does this) |

### API

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/api/todos` | — | 200 todos, newest first | — |
| POST | `/api/todos` | `{title}` | 201 todo | 422 blank title |
| PATCH | `/api/todos/:id` | `{title?, done?}` | 200 todo | 404, 422 |
| DELETE | `/api/todos/:id` | — | 204 | 404 |

A todo is `{id, title, done, createdAt}`. Titles are trimmed on the server; a
title with no non-whitespace character fails validation.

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
- 404 for a missing todo on rename, complete or delete.
- The list opens on the All filter (stated in the proposal, no scenario).
