# Project management, from Todos to a declarative application

Start with a simple shared Todo list. Evolve it into a project-management application, then extract reusable application behavior into a framework and use that framework to add Milestones.

## Product evolution

These changes are ordered and cumulative. Each introduces only its own scope; later features are not prerequisites for the first working application. Existing data and behavior carry forward.

| Change | Product outcome |
| --- | --- |
| [1. Basic Todos](openspec/changes/01-basic-todos/proposal.md) | Add, rename, delete and complete todos; filter all/open/done with counts; todos are kept. |
| [2. Users](openspec/changes/02-users/proposal.md) | Sign up, sign in and out; one shared list that shows who created and last changed each todo. |
| [3. Priority and API contracts](openspec/changes/03-task-priority-and-contracts/proposal.md) | Introduce priority, then require it without losing existing data; provide typed, validated APIs. |
| [4. Projects and reliable editing](openspec/changes/04-projects-and-reliable-editing/proposal.md) | Organize Todos into Projects and recover safely from conflicting or failed edits. |
| [5. Everyday usability](openspec/changes/05-keyboard-and-ui-polish/proposal.md) | Consistent keyboard behavior, focus, feedback, accessibility and responsive layouts. |
| [6. Declarative application and Milestones](openspec/changes/06-declarative-project-framework/proposal.md) | Define the existing app declaratively, provide named extension points and add Project Milestones using the framework. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
bun install --frozen-lockfile
bun run spec:check
```

## The application (Elysia on Bun, React with Vite)

Change 1 (Basic Todos) is implemented. The server is Elysia on Bun; the UI is
React built with Vite; data lives in PostgreSQL. See
[FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md) for which framework facilities are
used, and the change's [design](openspec/changes/01-basic-todos/design.md).

### Requirements

- Bun 1.3 or later
- PostgreSQL 17 on localhost:5432, with a login that can create databases
  (the tests create and drop disposable `todo_elysia_t_*` databases)

### Setup

```sh
bun install --frozen-lockfile
bunx playwright install chromium
```

Configuration comes from the environment: `DATABASE_URL` (required) and `PORT`
(default `8103`). Bun also reads a `.env` file in the repository root, which is
git-ignored; for development, put the development database's `DATABASE_URL`
there. Variables set in the environment take precedence over `.env`, so point
the production start at the real database explicitly, for example
`bun --env-file=/path/to/db.env run start`. The tests use `DATABASE_URL` only to
create and drop their own disposable databases; never point them at the real
database.

### Commands

| Command | What it does |
|---|---|
| `bun run db:migrate` | Applies the committed migrations in `drizzle/` to `DATABASE_URL`. Run before the first start and after every upgrade; the server never migrates, resets or reseeds on startup. |
| `bun run build` | Builds the UI into `dist/`. |
| `bun run check` | Type-checks server, UI and tests, and validates the OpenSpec documents. |
| `bun run test` | Runs the API tests, then builds and runs the browser tests (they start the production server on ports 8113–8114, which must be free). Each run uses disposable databases. |
| `bun run test:api` / `bun run test:e2e` | Just one of the two. |
| `bun run start` | Serves the API and the built UI on http://localhost:8103. |
| `bun run dev:server` and `bun run dev:web` | Development: the API with reload on 8103, and Vite on http://localhost:5203 (proxies `/api`). Run each in its own terminal. |
| `bun run db:generate` | After changing `src/server/schema.ts`: writes a new migration into `drizzle/` to commit. |

A full check from a clean clone:

```sh
bun install --frozen-lockfile
bunx playwright install chromium
bun run db:migrate
bun run build
bun run check
bun run test
bun run start
```

### HTTP operations

All under `/api`, JSON in and out. A todo is
`{"id": 1, "title": "Buy milk", "done": false, "createdAt": "2026-09-29T05:50:30.051Z"}`.
Every error, including an unknown route, is `{"error": "<message>"}` and never includes SQL or stack traces.

| Operation | Request | Success | Errors |
|---|---|---|---|
| List todos, newest first | `GET /api/todos` | 200, array of todos | — |
| Add a todo | `POST /api/todos` with `{"title": "Buy milk"}` | 201, the todo | 422 title missing, not text, blank or containing a NUL character; 400 malformed JSON |
| Rename and/or complete | `PATCH /api/todos/:id` with `{"title"?: string, "done"?: boolean}` | 200, the todo | 404 no such todo; 422 bad title (as above), `done` not true/false, or non-numeric id; 400 malformed JSON |
| Delete | `DELETE /api/todos/:id` | 204, no body | 404 no such todo |

Titles are trimmed of whitespace at either end; a title with nothing left is
rejected. Renaming or completing never changes a todo's place in the list.

```sh
curl -X POST localhost:8103/api/todos -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl localhost:8103/api/todos
curl -X PATCH localhost:8103/api/todos/1 -H 'content-type: application/json' -d '{"done":true}'
curl -X DELETE localhost:8103/api/todos/1
```
