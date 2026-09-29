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

Change 01 (basic todos) is built. See [FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md)
for which Encore facilities it uses.

### Prerequisites

- Node.js 20 or later
- [Encore CLI](https://encore.dev/docs/ts/install) 1.58 or later
- Docker, running (Encore runs its local Postgres in Docker)

### Setup and commands

Run these in order from a fresh clone:

```sh
npm ci                              # install
npx playwright install chromium     # browser for the UI tests
npm run build                       # build the UI into web/dist (Encore needs it before it starts)
npm run check                       # type-check browser and server code, lint
encore test                         # server tests (Encore creates a throwaway test database)
npm run test:e2e                    # browser tests; starts and stops its own server on port 8102
encore run --port 8102              # start; open http://localhost:8102
```

- **Migrations** live in `todo/migrations/`. `encore run` and `encore test`
  apply pending ones on startup; there is no separate migrate command yet.
- **Data** is in Encore's local Postgres. The browser tests use a separate
  namespace (`e2e`), so they never touch your list.
- **Stop port 8102 first:** `npm run test:e2e` fails if something is already
  serving on 8102.
- **Hot reload (optional):** with `encore run --port 8102` running, run
  `npm run dev` and open http://localhost:5202.
- **After changing an endpoint,** regenerate the browser client with
  `npm run gen`.

### HTTP operations

All bodies are JSON. A todo is `{ "id": number, "title": string, "done": boolean }`.
Titles are trimmed; a blank title is rejected.

| Operation | Request | Success |
| --- | --- | --- |
| List todos, newest first | `GET /todos` | `200 { "todos": [Todo, ...] }` |
| Add a todo | `POST /todos` `{ "title": "Buy milk" }` | `200 Todo` |
| Rename and/or mark done | `PATCH /todos/:id` `{ "title"?: string, "done"?: boolean }` | `200 Todo` |
| Delete a todo | `DELETE /todos/:id` | `200` |

Errors use Encore's format, `{ "code": ..., "message": ... }`:

- `400` / `invalid_argument` for a blank title or a malformed request.
- `404` / `not_found` for an unknown id.
- `500` / `internal` for anything unexpected, with no internal details.

```sh
curl -s localhost:8102/todos
curl -s -X POST localhost:8102/todos -d '{"title":"Buy milk"}'
curl -s -X PATCH localhost:8102/todos/1 -d '{"done":true}'
curl -s -X DELETE localhost:8102/todos/1
```

## Validate the documents

```sh
npm ci
npm run spec:check
```
