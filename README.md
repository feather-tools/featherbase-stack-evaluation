# Project management, from Todos to a declarative application

Start with a simple shared Todo list. Evolve it into a project-management application, then extract reusable application behavior into a framework and use that framework to add Milestones.

## Product evolution

These changes are ordered and cumulative. Each introduces only its own scope; later features are not prerequisites for the first working application. Existing data and behavior carry forward.

| Change | Product outcome |
| --- | --- |
| [1. Basic Todos](openspec/changes/01-basic-todos/proposal.md) | Add, rename, delete and complete todos; filter all/open/done with counts; todos are kept. |
| [2. Users](openspec/changes/02-users/proposal.md) | Sign up, sign in and out; one shared list that shows who created and last changed each todo. |
| [3. Priority and API contracts](openspec/changes/03-task-priority-and-contracts/proposal.md) | Priority on todos (existing become normal); a published, enforced API contract; migrations that keep existing data. |
| [4. Projects and reliable editing](openspec/changes/04-projects-and-reliable-editing/proposal.md) | Projects and title rules; competing edits caught; failed or lost saves retried without loss or duplicates. |
| [5. Everyday usability](openspec/changes/05-keyboard-and-ui-polish/proposal.md) | Keyboard and focus, current-only feedback, phone to desktop and 200% zoom, screen readers. |
| [6. Declarative application and Milestones](openspec/changes/06-declarative-project-framework/proposal.md) | Define the existing app declaratively, provide named extension points and add Project Milestones using the framework. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
bun install --frozen-lockfile
bun run spec:check
```

## The application (Elysia on Bun, React with Vite)

Changes 1 (Basic Todos), 2 (Users) and 3 (Priority and API contracts) are implemented. The server is Elysia on
Bun; the UI is React built with Vite; data lives in PostgreSQL. See
[FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md) for which framework facilities are
used, and each change's `design.md` for its decisions.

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
| `bun run db:migrate` | Applies the committed migrations in `drizzle/` to `DATABASE_URL`. Run before the first start and after every upgrade; the server never migrates, resets or reseeds on startup. Safe to run again (it changes nothing when up to date) or twice at once (a lock makes one wait); a failed run changes nothing and can be rerun once the cause is fixed. |
| `bun run build` | Builds the UI into `dist/`. |
| `bun run check` | Type-checks server, UI and tests, and validates the OpenSpec documents. |
| `bun run test` | Runs the API tests, then builds and runs the browser tests (they start the production server on free ports). Each run uses disposable databases. |
| `bun run test:api` / `bun run test:e2e` | Just one of the two. |
| `bun run start` | Serves the API and the built UI on http://localhost:8103 (or `PORT`). |
| `bun run dev:server` and `bun run dev:web` | Development: the API with reload on 8103, and Vite on http://localhost:5203 (proxies `/api/`). Run each in its own terminal. |
| `bun run db:generate` | After changing `src/server/schema.ts`: writes a new migration into `drizzle/` to commit. |

### Upgrading the real database and starting in production

The app never changes its database on startup. To upgrade and start against
the real database (its `DATABASE_URL` in a file such as `db.env`):

```sh
bun install --frozen-lockfile
bun run build
bun --env-file=/path/to/db.env run db:migrate
bun --env-file=/path/to/db.env run start
```

Every existing todo is kept; change 3's migration gives each one priority
`normal` and changes nothing else.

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

### Accounts

Open the app and choose **Create an account**: an email and a password of at
least 8 characters. You are then signed in and see the shared list; everyone
signed in sees every todo, with who created it and who last changed it. Todos
from before accounts existed show no creator. **Sign out** is at the top of the
list. Each todo has a priority (Low, Normal or High) you can change from its
row; new todos are Normal unless you pick another next to the title field. There is no password reset or email verification.

### HTTP operations

The API is published as an OpenAPI 3.1 document at
[`/api/openapi/json`](http://localhost:8103/api/openapi/json), with a browsable
version at [`/api/openapi`](http://localhost:8103/api/openapi). The document
is generated from the same route schemas that check every request and
response, so it can't drift from the server. A response that would break it
becomes a 500 instead.

All under `/api`, JSON in and out (other body types get 400). Every error, including an unknown route, is
`{"error": "<message>"}` and never includes SQL, stack traces or passwords.

Signing in sets an HttpOnly cookie named `session` (valid 30 days); send it
with every todo request. Without it, todo operations answer
401 `{"error": "Sign in first"}`.

| Operation | Request | Success | Errors |
|---|---|---|---|
| Sign up | `POST /api/auth/sign-up` with `{"email", "password"}` | 201 `{"user": {"id", "email"}}`, sets the cookie | 409 email taken; 422 invalid email or password under 8 characters |
| Sign in | `POST /api/auth/sign-in` with `{"email", "password"}` | 200 `{"user"}`, sets the cookie | 401 email or password is wrong; 422 |
| Who am I | `GET /api/auth/me` | 200 `{"user"}` | 401 |
| Sign out | `POST /api/auth/sign-out` | 204, clears the cookie | — |
| List todos, newest first | `GET /api/todos` | 200, array of todos | 401 |
| Add a todo | `POST /api/todos` with `{"title": "Buy milk", "priority"?: "low" \| "normal" \| "high"}` | 201, the todo (priority `normal` unless given) | 401; 422 title missing, not text, blank or containing a NUL character, or another priority; 400 malformed JSON |
| Rename, complete and/or reprioritise | `PATCH /api/todos/:id` with `{"title"?: string, "done"?: boolean, "priority"?: "low" \| "normal" \| "high"}` | 200, the todo | 401; 404 no such todo; 422 bad title (as above), `done` not true/false, another priority, or non-numeric id; 400 malformed JSON |
| Delete | `DELETE /api/todos/:id` | 204, no body | 401; 404 no such todo |

A todo is:

```json
{"id": 1, "title": "Buy milk", "done": false, "priority": "normal", "createdAt": "2026-09-29T05:50:30.051Z",
 "createdBy": {"id": 1, "email": "sam@example.com"}, "updatedBy": {"id": 1, "email": "sam@example.com"}}
```

`createdBy` and `updatedBy` are `null` for todos from before accounts. Titles
are trimmed of whitespace at either end; a title with nothing left is rejected.
Renaming or completing never changes a todo's place in the list.

With curl, keep the session in a cookie jar:

```sh
curl -c jar.txt -X POST localhost:8103/api/auth/sign-up -H 'content-type: application/json' -d '{"email":"sam@example.com","password":"correct horse"}'
curl -c jar.txt -X POST localhost:8103/api/auth/sign-in -H 'content-type: application/json' -d '{"email":"sam@example.com","password":"correct horse"}'
curl -b jar.txt -X POST localhost:8103/api/todos -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl -b jar.txt localhost:8103/api/todos
curl -b jar.txt -X PATCH localhost:8103/api/todos/1 -H 'content-type: application/json' -d '{"done":true}'
curl -b jar.txt -X PATCH localhost:8103/api/todos/1 -H 'content-type: application/json' -d '{"priority":"high"}'
curl -b jar.txt -X DELETE localhost:8103/api/todos/1
curl -b jar.txt -c jar.txt -X POST localhost:8103/api/auth/sign-out
```
