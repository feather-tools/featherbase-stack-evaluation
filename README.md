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

## The app (Encore.ts + React)

Changes 01 (basic todos) and 02 (users) are built. See
[FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md) for which Encore facilities they use.

### Prerequisites

- Node.js 20 or later
- [Encore CLI](https://encore.dev/docs/ts/install) 1.58 or later
- Docker, running (Encore runs its local Postgres in Docker)

### Setup and commands

Run these in order from a fresh clone:

```sh
npm ci                              # install
npx playwright install chromium     # browser for the UI tests
npm run build                       # generate Encore's wrappers and the browser client, build the UI into web/dist
npm run check                       # type-check browser and server code, lint
encore test                         # server tests (Encore creates a throwaway test database)
npm run test:e2e                    # browser tests; start and stop their own server on a free port
npm run serve                       # start; open http://localhost:8102
```

- **Accounts:** open the app, type an email and a password (at least 8
  characters) and choose **Create account**. Next time, **Sign in**. Everyone
  signed in shares one list; each todo shows who created it and who last
  changed it. Todos from before accounts show neither.
- **Ports** come from the environment. `API_PORT` (default 8102) is where
  `npm run serve` listens and where the hot-reload UI sends its requests;
  `WEB_PORT` (default 5202) is the hot-reload UI's own port. The browser tests
  pick a free port themselves, so they run beside a server you started.
- **Migrations** live in `todo/migrations/`. `npm run serve` and `encore test`
  apply pending ones on startup; there is no separate migrate command yet.
- **Data** is in Encore's local Postgres. The browser tests use a separate
  namespace (`e2e`) and empty it at the start of each run, so they never
  touch your list.
- **Hot reload (optional):** with `npm run serve` running, run `npm run dev`
  in a second terminal and open http://localhost:5202.
- **The browser client** `src/lib/client.ts` is generated from the endpoints
  by `npm run gen` (which `build` and `dev` run first) and is not committed.
  Encore parses the browser code too, so `gen` first writes an empty
  placeholder when the client is missing (a fresh clone).

### HTTP operations

All bodies are JSON. Everything except signing up and in needs the
`session` cookie that signing up or in sets.

A todo is `{ "id": number, "title": string, "done": boolean, "createdBy":
string | null, "updatedBy": string | null }`; `createdBy` and `updatedBy`
are emails, `null` for todos from before accounts. Titles are trimmed; a
blank title is rejected.

| Operation | Request | Success |
| --- | --- | --- |
| Create an account (and sign in) | `POST /auth/signup` `{ "email": "sam@example.com", "password": "at least 8 chars" }` | `200 { "user": { "id", "email" } }` + `Set-Cookie: session=…` |
| Sign in | `POST /auth/signin` `{ "email", "password" }` | `200 { "user": { "id", "email" } }` + `Set-Cookie: session=…` |
| Who am I | `GET /auth/me` | `200 { "id", "email" }` |
| Sign out | `POST /auth/signout` | `200 { "signedOut": true }`, cookie cleared |
| List todos, newest first | `GET /todos` | `200 { "todos": [Todo, ...] }` |
| Add a todo | `POST /todos` `{ "title": "Buy milk" }` | `200 Todo` |
| Rename and/or mark done | `PATCH /todos/:id` `{ "title"?: string, "done"?: boolean }` | `200 Todo` |
| Delete a todo | `DELETE /todos/:id` | `200` |

Errors use Encore's format, `{ "code": ..., "message": ... }`:

- `401` / `unauthenticated` without a valid session, and for a wrong email
  or password ("Wrong email or password.").
- `409` / `already_exists` when signing up with an email that has an account
  ("That email is already taken.").
- `400` / `invalid_argument` for a blank title, a title containing a NUL
  character, an email that isn't one, a password under 8 characters, a
  non-numeric id or a malformed request.
- `404` / `not_found` for an id that names no todo, and for unknown routes.
- `500` / `internal` for anything unexpected, with no internal details.

With the app running on the default port, curl keeps the session in a
cookie jar (`-c` saves it, `-b` sends it):

```sh
curl -s -c jar localhost:8102/auth/signup -d '{"email":"sam@example.com","password":"correct horse"}'
curl -s -c jar localhost:8102/auth/signin -d '{"email":"sam@example.com","password":"correct horse"}'
curl -s -b jar localhost:8102/todos
curl -s -b jar -X POST localhost:8102/todos -d '{"title":"Buy milk"}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"title":"Buy bread"}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"done":true}'
curl -s -b jar -X DELETE localhost:8102/todos/1
curl -s -b jar -c jar -X POST localhost:8102/auth/signout
```

## Validate the documents

```sh
npm ci
npm run spec:check
```
