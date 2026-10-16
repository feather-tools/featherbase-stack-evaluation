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
| [6. App layout and look](openspec/changes/06-app-layout/proposal.md) | A project-management shell: My tasks, All tasks, projects in the sidebar, starred projects as tabs, visible priority, easy moves; shadcn/ui throughout. |
| [7. Tables from Excel or on screen](openspec/changes/07-tables/proposal.md) | A generic CRUD generator: tables from an Excel upload or an on-screen designer, in modules as schemas; Excel-like grid, type-aware forms, filters, comments. |
| [8. Change a table after it exists](../../spec/openspec/changes/08-change-tables/proposal.md) | Add columns with defaults or a backfill, rename safely, change types with a rehearsal, remove to a trash; tables renamed, moved and deleted without losing data. |
| [9. Table history](../../spec/openspec/changes/09-table-history/proposal.md) | Every design change to every table recorded — who, when, what, rows affected — with undo for the reversible ones. |
| [10. Rebuild on tables, then Milestones](../../spec/openspec/changes/10-rebuild-on-tables/proposal.md) | Todos and projects move onto the table engine unchanged for users; Milestones added as a table. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## The app (Encore.ts + React)

Changes 01 (basic todos), 02 (users), 03 (priority and API contracts), 04
(projects and reliable editing), 05 (everyday usability) and 06 (app
layout) are built. See [FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md) for which Encore
facilities they use.

### Prerequisites

- Node.js 22.18 or later (the scripts in `scripts/` run as TypeScript directly)
- [Encore CLI](https://encore.dev/docs/ts/install) 1.58 or later
- Docker, running (Encore runs its local Postgres in Docker, and the
  production start runs the app's image)
- PostgreSQL for the production start and the migration tests: a
  `DATABASE_URL` whose user can create databases

### Setup and commands

Run these in order from a fresh clone. `DEV_DATABASE_URL` below is any
Postgres server where you may create databases (the migration tests make and
drop their own `todo_encore_t_*` databases there); it is never your real
database.

```sh
npm ci                              # install
npx playwright install chromium     # browser for the UI tests
npm run build                       # generate Encore's wrappers and the browser client, build the UI into web/dist
npm run check                       # regenerate the client, type-check browser and server code, lint, check the API contract is current
encore test                         # server tests (Encore creates a throwaway test database)
DATABASE_URL=$DEV_DATABASE_URL npm run test:migrate   # migration tests
npm run test:e2e                    # browser tests; start and stop their own server on a free port
npm run serve                       # development server; open http://localhost:8102
```

### Production

Built in change 03. Since then the evaluation runs in a development setup
only (the harness checklist no longer asks for a production start), so this
path is kept but not extended or re-verified after change 03.

The production start runs Encore's self-hosted Docker image against the
database in `DATABASE_URL`. Migrating is a separate step; starting never
changes the schema.

```sh
npm run build:prod                  # build the UI, then the image todo-encore:local (encore build docker)
DATABASE_URL=postgres://... npm run migrate   # apply pending migrations; running it again changes nothing
DATABASE_URL=postgres://... npm start         # serve on API_PORT (default 8102); Ctrl-C stops it
```

- `npm run migrate` applies `todo/migrations/*.up.sql` in order, each in its
  own transaction with its version bump, recorded in `schema_migrations`
  (the same table Encore uses). If a migration fails it is rolled back, the
  database stays at the previous version, and you can run it again once the
  cause is fixed.
- `npm start` writes Encore's infrastructure config from `DATABASE_URL`
  into a private temp file and runs the image with it. `localhost` in the
  URL is reached from the container as `host.docker.internal`. It listens
  on 127.0.0.1; set `BIND_ADDRESS=0.0.0.0` to listen on every interface.
- `encore build docker` (inside `npm run build:prod`) hangs in a
  `git worktree` checkout with Encore 1.58.6; run it from an ordinary clone.

### Notes

- **Accounts:** open the app, type an email and a password (at least 8
  characters) and choose **Create account**. Next time, **Sign in**. Everyone
  signed in shares one list; each todo shows who created it and who last
  changed it. Todos from before accounts show neither.
- **Layout (change 06):** the sidebar has **My tasks** (todos without a
  project), **All tasks** (every todo, labelled with its project or "My
  tasks"), **Projects** and every project, each with its number of open
  todos. The top bar holds your account button (your initials): its menu
  shows your email, **Light** / **Dark** and **Sign out**. The theme is
  remembered on this browser. On a phone, **Open menu** shows the sidebar.
- **Projects:** choose **Projects**, then **New project**. Choose a project
  in the sidebar or on the Projects page to see its todos; the All/Open/Done
  counts follow. Star a project (the star next to it) to pin it as a tab at
  the top of the page; your stars are yours alone. A todo added while
  viewing a project goes into it; in My tasks or All tasks it has no
  project. A project with todos can't be deleted.
- **Moving todos:** a todo's **Task actions** menu (⋯) → the project or My
  tasks; or drag the todo onto a project or My tasks in the sidebar; or tick
  several todos' **Select** boxes (they show when you point at or tab to a
  todo) and use **Move selected to**.
- **Titles** (todos and projects) are 1 to 200 characters after trimming,
  with no line breaks. Todos saved before these rules that break them are
  listed under "Titles to fix"; they are never changed for you.
- **Editing safely:** if someone else changed a todo while you were
  renaming it, your save is refused and their title is shown next to yours;
  **Save mine anyway** saves yours deliberately. A save that fails (no
  connection, database down) keeps what you typed and offers **Retry**,
  which never adds a todo twice.
- **Readiness:** `GET /ready` answers `200 { "ready": true, "schemaVersion": 6 }`
  only when the database answers and is migrated; otherwise `503`.
- **Priority:** each todo is low, normal or high, shown as a badge (a flag
  for High, a down arrow for Low). Choosing the badge cycles Low → Normal →
  High; the Task actions menu also has Priority. Choose it before adding
  with "New todo priority". It starts at Normal. Open high-priority todos
  have a red bar.
- **Ports** come from the environment. `API_PORT` (default 8102) is where
  `npm run serve` and `npm start` listen and where the hot-reload UI sends
  its requests; `WEB_PORT` (default 5202) is the hot-reload UI's own port.
  The browser tests pick a free port themselves, so they run beside a
  server you started.
- **Migrations** live in `todo/migrations/`. The development server
  (`npm run serve`) and `encore test` apply pending ones themselves, as
  Encore does in development (restart `npm run serve` after adding one);
  the production start doesn't — use `npm run migrate`.
- **Data** in development is in Encore's local Postgres. The browser tests
  use a separate namespace (`e2e`) and empty it at the start of each run, so
  they never touch your list.
- **Hot reload (optional):** with `npm run serve` running, run `npm run dev`
  in a second terminal and open http://localhost:5202.
- **The browser client** `src/lib/client.ts` is generated from the endpoints
  by `npm run gen` (which `build`, `dev` and `check` run first) and is not
  committed. Encore parses the browser code too, so `gen` first writes an
  empty placeholder when the client is missing (a fresh clone).
- **The API contract** is `todo/contract/openapi.json` (OpenAPI 3.1),
  served at `GET /openapi.json`. After changing an endpoint, run
  `npm run contract` and commit the result; `npm run check` fails while it
  is out of date.

### Keyboard, screens and screen readers (change 05)

- Everything works from the keyboard in page order (Tab / Shift+Tab, Enter,
  Space, Escape to cancel a rename). After adding, saving, cancelling,
  deleting, retrying or resolving a conflict, focus lands on a sensible
  control (see `openspec/changes/05-keyboard-and-ui-polish/design.md`), and
  focus is always outlined.
- One status line under the header says "Saving…" or "Saved."; an error
  replaces it and appears next to the field or todo it is about.
- Screenshots (change 06): 1440 px [light](docs/screenshots/app-1440-light.png)
  and [dark](docs/screenshots/app-1440-dark.png); 390 px
  [light](docs/screenshots/app-390-light.png) and
  [dark](docs/screenshots/app-390-dark.png).

What was checked, and how:

| Check | How | Done |
| --- | --- | --- |
| Keyboard-only use, focus after each action, visible focus | Browser tests pressing real keys (`e2e/usability.spec.ts`) | automated |
| No sideways scrolling, every control in view, at 320, 390, 640, 768 and 1440 px | Browser tests at those viewport widths | automated |
| 200% zoom | Emulated as a 640 px viewport (a 1280 px window at 200%) | automated, emulated only |
| Accessible names, states, errors tied to fields, each error announced once (counted) | Browser tests reading the accessibility tree and ARIA attributes | automated |
| WCAG 2.2 AA rules axe-core can detect (contrast, names, target size, ARIA use) | `@axe-core/playwright` with the tags wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa, on the sign-in form, the list, a selection, the account menu, dark, the Projects page, a project, an error, a rename, a conflict, a phone width and its open menu: no violations | automated |
| Keyboard walk-through of this change's scenarios | By hand, in Chromium, finding controls by name | by hand |
| A real screen reader (VoiceOver, NVDA, JAWS) | — | **not done** |
| Real browser zoom, real phones and tablets, other browsers (Safari, Firefox) | — | **not done** |

Automated checks find only part of what matters to people who use
assistive technology; none of this is a certification of accessibility.

### HTTP operations

All bodies are JSON. Everything except signing up and in needs the
`session` cookie that signing up or in sets.

The full contract, with every operation, input, response and error, is the
OpenAPI 3.1 document at `GET /openapi.json`. Every request is checked
against it before it is handled (fields it doesn't list are ignored), and a
response that would break it becomes a `500` instead.

A todo is `{ "id": number, "title": string, "done": boolean, "priority":
"low" | "normal" | "high", "projectId": number | null, "version": number,
"createdBy": string | null, "updatedBy": string | null }`; `createdBy` and
`updatedBy` are emails, `null` for todos from before accounts. A project is
`{ "id": number, "title": string }`. Titles are trimmed, then must be 1 to
200 characters with no line breaks.

- **Changing a todo needs its `version`** (the one you last saw). If
  someone changed it since, you get `409 aborted` with the todo as it is now
  in `details.current`; send its `version` to save over it deliberately.
- **Retrying safely:** send an `Idempotency-Key` header (any unique string)
  when adding a todo or project, or changing a todo. Sending the same
  request with the same key again returns the first result instead of
  adding a duplicate or reporting a conflict. If the todo that key added
  has since been deleted, adding it again with that key is `404` ("That
  todo was deleted."), so a late retry never brings a deleted todo back.

| Operation | Request | Success |
| --- | --- | --- |
| Create an account (and sign in) | `POST /auth/signup` `{ "email": "sam@example.com", "password": "at least 8 chars" }` | `200 { "user": { "id", "email" } }` + `Set-Cookie: session=…` |
| Sign in | `POST /auth/signin` `{ "email", "password" }` | `200 { "user": { "id", "email" } }` + `Set-Cookie: session=…` |
| Who am I | `GET /auth/me` | `200 { "id", "email" }` |
| Sign out | `POST /auth/signout` | `200 { "signedOut": true }`, cookie cleared |
| List todos, newest first | `GET /todos` | `200 { "todos": [Todo, ...] }` |
| Add a todo | `POST /todos` `{ "title": "Buy milk", "priority"?: "low" \| "normal" \| "high", "projectId"?: number \| null }` (normal, no project if left out) | `200 Todo` |
| Rename, mark done, set priority and/or move | `PATCH /todos/:id` `{ "version": number, "title"?: string, "done"?: boolean, "priority"?: ..., "projectId"?: number \| null }` (`null` takes it out of its project) | `200 Todo` |
| Todos whose titles break the rules | `GET /todos/title-problems` | `200 { "problems": [{ "id", "title", "rule" }] }` |
| List projects | `GET /projects` | `200 { "projects": [Project, ...] }` |
| Create a project | `POST /projects` `{ "title": "Home" }` | `200 Project` |
| Rename a project | `PATCH /projects/:id` `{ "title": "House" }` | `200 Project` |
| Delete a project (only if empty) | `DELETE /projects/:id` | `200` |
| Readiness | `GET /ready` (no sign-in) | `200 { "ready": true, "schemaVersion": 6 }` |
| The API contract | `GET /openapi.json` | `200` OpenAPI 3.1 document |
| Delete a todo | `DELETE /todos/:id` | `200` |
| My starred projects, oldest star first | `GET /stars` | `200 { "projectIds": [number, ...] }` |
| Star a project (again changes nothing) | `PUT /stars/:projectId` | `200 { "projectIds": [...] }` |
| Unstar a project | `DELETE /stars/:projectId` | `200 { "projectIds": [...] }` |

Errors use Encore's format, `{ "code": ..., "message": ... }`:

- `401` / `unauthenticated` without a valid session, and for a wrong email
  or password ("Wrong email or password.").
- `409` / `already_exists` when signing up with an email that has an account
  ("That email is already taken.").
- `400` / `invalid_argument` for a title that breaks the title rules
  (`details.rule` is `blank`, `too-long` or `line-break`), a title
  containing a NUL character, a missing `version`, a priority other than low, normal or high, an email that isn't
  one, a password under 8 characters, a non-numeric id or a malformed
  request. Nothing is saved.
- `400` / `failed_precondition` for deleting a project that still has
  todos, or naming a project that doesn't exist. Nothing changes.
- `404` / `not_found` for an id that names no todo or project (for example
  one deleted meanwhile), and for unknown routes.
- `409` / `aborted` when the todo changed since the `version` you sent.
- `503` / `unavailable` when the database is unavailable: nothing was
  saved; try again shortly.
- `500` / `internal` for anything unexpected, including a response the
  server built that breaks the contract, with no internal details.

With the app running on the default port, curl keeps the session in a
cookie jar (`-c` saves it, `-b` sends it):

```sh
curl -s -c jar localhost:8102/auth/signup -d '{"email":"sam@example.com","password":"correct horse"}'
curl -s -c jar localhost:8102/auth/signin -d '{"email":"sam@example.com","password":"correct horse"}'
curl -s -b jar localhost:8102/todos
curl -s -b jar -X POST localhost:8102/todos -d '{"title":"Buy milk"}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"version":1,"title":"Buy bread"}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"version":2,"done":true}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"version":3,"priority":"high"}'
curl -s -b jar -X POST localhost:8102/projects -H 'Idempotency-Key: 7f1c' -d '{"title":"Home"}'
curl -s -b jar -X PATCH localhost:8102/todos/1 -d '{"version":4,"projectId":1}'
curl -s -b jar -X PUT localhost:8102/stars/1
curl -s -b jar localhost:8102/stars
curl -s localhost:8102/ready
curl -s -b jar -X DELETE localhost:8102/todos/1
curl -s -b jar -c jar -X POST localhost:8102/auth/signout
```

## Validate the documents

```sh
npm ci
npm run spec:check
```
