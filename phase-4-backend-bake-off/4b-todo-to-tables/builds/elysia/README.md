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
| [8. Change a table after it exists](openspec/changes/08-change-tables/proposal.md) | Add columns with defaults or a backfill, rename safely, change types with a rehearsal, remove to a trash; tables renamed, moved and deleted without losing data. |
| [9. Table history](openspec/changes/09-table-history/proposal.md) | Every design change to every table recorded — who, when, what, rows affected — with undo for the reversible ones. |
| [10. Rebuild on tables, then Milestones](openspec/changes/10-rebuild-on-tables/proposal.md) | Todos and projects move onto the table engine unchanged for users; Milestones added as a table. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
bun install --frozen-lockfile
bun run spec:check
```

## The application (Elysia on Bun, React with Vite)

Changes 1 to 6 are implemented: basic todos, users, priority and API contracts, projects and reliable editing, everyday usability, and the app layout. Change 7, tables from Excel or on screen, is implemented too (see **Tables** below). The server is Elysia on
Bun; the UI is React built with Vite, styled with shadcn/ui components on Tailwind CSS; data lives in PostgreSQL. See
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

Configuration comes from the environment: `DATABASE_URL` (required), `PORT`
(the API, default `8103`) and `WEB_PORT` (the Vite development server, default
`5203`, which proxies `/api/` to `PORT`). Bun also reads a `.env` file in the repository root, which is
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
| `bun run start` | Serves the API and the built UI on http://localhost:8103 (or `PORT`). `GET /api/health/ready` answers 200 once the database is reachable and migrated. |
| `bun run dev:server` and `bun run dev:web` | Development: the API with reload on `PORT` (8103), and Vite on http://localhost:5203 (or `WEB_PORT`) (proxies `/api/`). Run each in its own terminal. |
| `bun run db:generate` | After changing `src/server/schema.ts`: writes a new migration into `drizzle/` to commit. |
| `bun run screenshots` | Rewrites `docs/screenshots/` (desktop 1440 and phone 390, light and dark, and the phone menu; for tables, the import review, designer, grid and form, light and dark) from a throwaway database. Not part of `test`, so tests never change committed files. |

### Upgrading the real database and starting in production

The app never changes its database on startup. To upgrade and start against
the real database (its `DATABASE_URL` in a file such as `db.env`):

```sh
bun install --frozen-lockfile
bun run build
bun --env-file=/path/to/db.env run db:migrate
bun --env-file=/path/to/db.env run start
```

Every existing todo is kept. Change 3's migration gives each one priority
`normal`; change 4's puts none in a project and leaves every title as it
was, even ones that break the new title rules (the app lists those under
**Titles to fix**).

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

### Using the app

Open the app and choose **Create an account**: an email and a password of at
least 8 characters. You are then signed in and see **All tasks**; everyone
signed in sees every todo, with who created it and who last changed it. Todos
from before accounts existed show no creator. **Sign out** is at the top.
There is no password reset or email verification.

- **The shell.** The sidebar runs the full height: the app name, then **My
  tasks** (tasks in no project), **All tasks** (everything, each labelled
  with its project or "My tasks"), **Projects**, and every project with its
  number of open tasks. Beside it, the top bar holds your account button (a
  round avatar with your initials). The body starts with your starred
  projects as tabs, then the view's title and its All / Open / Done filters,
  the add box and the list.
- **Account and theme.** The account button's menu shows your email, a Light
  / Dark theme choice and **Sign out**. The theme starts light, changes at
  once and is remembered on this browser (a cookie); the page loads in it
  with no flash.
  Each view has an address (`/my-tasks`, `/`, `/projects`, `/projects/3`), so
  reloading keeps it. On a phone the sidebar is behind **Open menu**.
- **Adding.** A task added in My tasks or All tasks has no project; one added
  while viewing a project goes into it. New tasks are Normal unless you pick
  another next to the title field.
- **Filters.** All, Open and Done, with counts, sit beside every view's title.
- **Rows.** One round check marks a task done. The **Select** box appears when
  you hover or focus a task, and stays on every row while anything is
  selected.
- **Priority.** Each task shows a badge: High (flag), Normal (dash), Low (down
  arrow). Choosing it goes Low → Normal → High → Low and saves. Open
  high-priority tasks have a red bar and a bold title; done tasks are struck
  through.
- **Task actions** (⋯ on each task): Rename, Priority, Move to (My tasks or a
  project) and Delete. Double-clicking a title also renames it.
- **Moving.** Use Move to, drag a task onto My tasks or a project in the
  sidebar, or tick **Select** on several tasks and use **Move selected to**
  (they all move, or none do).
- **Projects.** **Projects** lists every project with its open and done
  counts, and **New project**. A project's own view has a ⋯ **Project
  actions** menu with **Rename project** and **Delete project**; a project
  that still has tasks can't be deleted.
- **Stars.** The star next to a project (sidebar, Projects page, its heading)
  pins it as a tab. Stars are yours alone and stay across sign-ins; the ✕ on
  a tab unstars it. Tabs are in the order you starred them.
- **Title rules.** Todo titles and project names are 1 to 200 characters after
  trimming (an emoji counts as one) with no line breaks. Todos saved before
  these rules that break them are listed under **Titles to fix**, unchanged,
  until someone renames them.
- **Competing edits.** If someone else saved the todo while you were renaming
  it, your save is refused and you see their title next to yours; **Save mine
  anyway** saves yours deliberately. If it was deleted, you're told, and your
  text stays in the field.
- **Failures.** If a save can't reach the server or the database is down,
  you're told it wasn't saved, your text stays, and **Retry** sends it again
  (an add is never made twice). If the database is down when you open the
  app, it says so (not the sign-in form), with **Try again**.
- **Typing ahead.** You can type the next todo while one is still being
  added; the reply doesn't erase it.

### Tables (change 07)

**Tables** in the sidebar lists every table under its module; **New table**
makes one in three ways: start empty, paste a header row, or upload an Excel
or CSV file. For a file, pick the sheet and the header row; each column gets
a suggested type (Text, Number, Currency, Date, Single choice and 11 more)
with sample values and how many fit. Change any of them, then read the dry
run (which rows would fail, and why) before anything is created. Every table
also gets an ID, who created and last changed each record and when, comments
and history. Addresses: `/tables/new`, `/tables/:id`, `/tables/:id/columns`,
`/tables/:id/import`.

- **The grid** edits like a spreadsheet: arrow keys, Enter or typing to
  edit, Tab to move on, Escape to cancel, Shift+arrows to select a range,
  Ctrl/Cmd+C and V (pasting past the last row asks to add rows), Delete to
  clear, Ctrl/Cmd+Z to undo. Every cell saves by itself; if someone changed
  the record since you loaded it, you choose Keep mine or Keep theirs. A
  value that doesn't fit its column is kept and flagged, never dropped.
- **Filter, Sort, Hide fields, Search**, dragging headers to reorder and
  their edges to resize: remembered per person, per table.
- **The form** opens from a row's expand button: every field, the record's
  details, comments and history, and files.
- **Values are never changed silently.** A value that doesn't fit its
  column is kept as typed and flagged, in the grid, imports and exports.
  Number types don't take text that would read differently (a leading `+`,
  digits in space-separated groups, leading zeros: use Phone or Text), or
  more than 15 significant digits. Currency takes at most 2 decimal places
  (12.345 is kept flagged, not rounded), a Date no time of day, and a Date &
  time no more than milliseconds.
- **Date & time** is shown and typed on your own clock; the server's own
  text (history) is in UTC and says so. An Excel date cell imports as the
  day the sheet shows.
- **Choice colours and descriptions** are set in the designer and on the
  Columns page; a description is the hint under the field in the form.
- **Columns** adds, renames, reorders, retypes and removes columns. A
  retype shows first what will convert; what won't is kept and flagged.
  Removing asks you to type the column's name.
- **Import** adds rows to an existing table, or updates rows matched on a
  column; failed rows download as .xlsx. **Export** saves the current view as
  .xlsx or .csv. Up to 50,000 rows per import.

### Keyboard, screen readers and small screens

- **Keyboard.** Everything works with Tab, Shift+Tab, Enter, Space and
  Escape, in page order, with a visible focus outline. After adding, focus
  stays in the new todo field. A task's actions menu opens with Enter and is
  walked with the arrow keys (→ opens Priority and Move to). After saving,
  cancelling, retrying or resolving a rename, focus returns to that task's
  Task actions button. After a delete, it goes to the next task (or the new
  todo field when none is left). After deleting a project, it goes to the All
  tasks heading. When a task leaves the view (Move to, Move selected to),
  focus goes to the next task, else the add box; closing a tab moves it to
  the next tab. Motion is brief and is switched off when your system asks
  for reduced motion. Dragging is mouse-only; its keyboard route is Move to, or
  Select and Move selected to.
- **Feedback.** A status line under the heading says what is happening now
  ("Saving…", then "Saved “Buy bread”"); anything newer replaces it, and a
  failure clears it. Errors sit next to their field and are tied to it
  (`aria-describedby`, `aria-invalid`).
- **Screen readers.** Every control has a name; Select and Done are
  checkboxes, the chosen filter is "pressed", the current view's sidebar link
  is the current page, sidebar counts are read as each entry's description
  ("2 open"), priority badges are named "Priority: High", and each row's
  controls are described by the task's title. Errors are announced once (one `alert`
  each) and outcomes through the status line.
- **Screens.** Usable from 320 to 1440 pixels wide and at 200% zoom, with long
  titles and long project names, without sideways scrolling. See
  `docs/screenshots/`.

**What was checked, and how.** Automated, in Chromium through Playwright:
keyboard-only flows with real key presses and focus checked after each
action; layout at 320, 390, 720 and 1440 pixels (720 is how 1440 lays out at
200% zoom) with no sideways scroll and every row action on screen; errors
tied to their fields and in exactly one live region; and an axe-core scan
(`@axe-core/playwright`) of the sign-in page, the list, and a rename with an
error, which reported no violations; the actions menu and moving by keyboard;
the phone sidebar at 390 pixels. Also looked at by the implementer, in
Chromium only: the screenshots, and the keyboard flow and focus outline.
**Not checked:** a real screen reader (VoiceOver, NVDA, JAWS, TalkBack), real
phones or tablets, real browser zoom (Ctrl/Cmd +), Firefox and Safari,
Windows high-contrast mode, and reduced motion. Automated checks find some
problems, not all; this is not an accessibility certification.

### HTTP operations

The API is published as an OpenAPI 3.1 document at
[`/api/openapi/json`](http://localhost:8103/api/openapi/json), with a browsable
version at [`/api/openapi`](http://localhost:8103/api/openapi). The document
is generated from the same route schemas that check every request and
response, so it can't drift from the server, and the tests validate it as
OpenAPI 3.1. A response that would break it becomes a 500 instead.

All under `/api`, JSON in and out (other body types get 400). Every error,
including an unknown route, is `{"error": "<message>"}` and never includes
SQL, stack traces or passwords. **503** means the database is unavailable:
nothing was saved; send the same request again later.

Signing in sets an HttpOnly cookie named `session` (valid 30 days); send it
with every todo and project request. Without it they answer
401 `{"error": "Sign in first"}`.

| Operation | Request | Success | Errors |
|---|---|---|---|
| Sign up | `POST /api/auth/sign-up` with `{"email", "password"}` | 201 `{"user": {"id", "email"}}`, sets the cookie | 409 email taken; 422 invalid email or password under 8 characters |
| Sign in | `POST /api/auth/sign-in` with `{"email", "password"}` | 200 `{"user"}`, sets the cookie | 401 email or password is wrong; 422 |
| Who am I | `GET /api/auth/me` | 200 `{"user"}` | 401 |
| Sign out | `POST /api/auth/sign-out` | 204, clears the cookie | — |
| List todos, newest first | `GET /api/todos` | 200, array of todos | 401 |
| Add a todo | `POST /api/todos` with `{"title", "priority"?, "projectId"?, "requestId"?}` | 201, the todo | 401; 422 title breaks the rules, unknown priority or project; 400 malformed JSON |
| Change a todo | `PATCH /api/todos/:id` with any of `{"title", "done", "priority", "projectId", "version"}`; `version` is required with `title` | 200, the todo | 401; 404 no such todo; **409** `{"error", "current"}` someone changed it since `version`; 422 as above |
| Delete a todo | `DELETE /api/todos/:id` | 204, no body | 401; 404 no such todo |
| List projects by name | `GET /api/projects` | 200, array of `{"id", "name", "createdAt", "starred", "tab"}` (stars are yours; `tab` is its place among your tabs) | 401 |
| Create a project | `POST /api/projects` with `{"name", "requestId"?}` | 201, the project | 401; 422 name breaks the title rules |
| Rename a project | `PATCH /api/projects/:id` with `{"name"}` | 200, the project | 401; 404; 422 |
| Delete a project | `DELETE /api/projects/:id` | 204 (its stars go too) | 401; 404; **409** it still has todos |
| Star / unstar a project | `PUT` / `DELETE /api/projects/:id/star` | 204; a repeat changes nothing | 401; 404 |
| Move several todos | `POST /api/todos/move` with `{"ids", "projectId"}` (`null` for none) | 200, the moved todos | 401; 404 any of them is gone (nothing moves); 422 no such project |
| Readiness | `GET /api/health/ready` (no sign-in) | 200 `{"ready": true}` | 503 `{"ready": false, "reason"}`: database unreachable or not fully migrated |

A todo is:

```json
{"id": 1, "title": "Buy milk", "done": false, "priority": "normal", "projectId": null,
 "version": 1, "titleProblem": null, "createdAt": "2026-09-29T05:50:30.051Z",
 "createdBy": {"id": 1, "email": "sam@example.com"}, "updatedBy": {"id": 1, "email": "sam@example.com"}}
```

- `createdBy` and `updatedBy` are `null` for todos from before accounts.
- `titleProblem` says why a title saved before the title rules breaks them,
  or is `null`.
- `version` goes up by one on every change. To rename, send the version you
  started from: if someone changed the todo since, nothing is saved and you
  get 409 with `current`, the todo as it is now. Sending the same change again
  (a retry after a lost reply) succeeds rather than conflicting.
- `requestId` (a UUID you choose once per add) makes an add safe to retry: a
  repeat returns the todo or project the first attempt created.
- Ids (`:id`, `projectId`) are whole numbers from 1 to 9007199254740991 and
  `version` a whole number from 1; anything else, such as `2.6` or `1e30`, is
  422 and changes nothing.
- Priority is `low`, `normal` (the default) or `high`. Titles are trimmed;
  renaming or completing never changes a todo's place in the list.

With curl, keep the session in a cookie jar:

```sh
curl -c jar.txt -X POST localhost:8103/api/auth/sign-up -H 'content-type: application/json' -d '{"email":"sam@example.com","password":"correct horse"}'
curl -c jar.txt -X POST localhost:8103/api/auth/sign-in -H 'content-type: application/json' -d '{"email":"sam@example.com","password":"correct horse"}'
curl -b jar.txt -X POST localhost:8103/api/projects -H 'content-type: application/json' -d '{"name":"Errands"}'
curl -b jar.txt -X POST localhost:8103/api/todos -H 'content-type: application/json' -d '{"title":"Buy milk","projectId":1,"requestId":"0b6f7c1e-4c1a-4d8e-9a57-2f0c1d2e3f4a"}'
curl -b jar.txt localhost:8103/api/todos
curl -b jar.txt -X PATCH localhost:8103/api/todos/1 -H 'content-type: application/json' -d '{"done":true,"priority":"high"}'
curl -b jar.txt -X PATCH localhost:8103/api/todos/1 -H 'content-type: application/json' -d '{"title":"Buy oat milk","version":2}'
curl -b jar.txt -X DELETE localhost:8103/api/todos/1
curl -b jar.txt -X DELETE localhost:8103/api/projects/1
curl localhost:8103/api/health/ready
curl -b jar.txt -c jar.txt -X POST localhost:8103/api/auth/sign-out
```

#### Tables and their records

Each table has its own paths in the API document, with its columns and their
types: `/api/data/<module>/<table>` and `/api/data/<module>/<table>/{id}`
(module and table as database names, such as `purchasing/suppliers`). Values
are keyed by column database name; each is checked by its column's type, the
same rules as typing in the grid. Numbers are JSON numbers; one with more than 15 significant digits is read exactly as sent (never rounded), so it is saved only if its column holds it exactly, and is otherwise refused (422). A date and time is an ISO instant (one without a zone is
UTC). Text anywhere in a request can't contain the NUL character (422).
A value must have its column's JSON shape: an object or a list is refused
(422), except a list of options for Multiple choice. The body of a write is
a JSON object. Text holds at most 10,000 characters (Long text 1,000,000); a
request over 64 MB is 413, and one sent without its length (chunked) is 411.
`POST /api/tables` can take `import` (rows, row numbers and which file column
fills each column, by position): the table and its rows are made together, or
not at all. An import takes at most 50,000 rows.

| Operation | Request | Success | Errors |
|---|---|---|---|
| List records | `GET /api/data/:module/:table?filter=&sort=&q=&timeZone=&limit=&offset=` (`timeZone`, an IANA name, sets which day "is" means for a date and time; UTC if absent); `filter` is JSON `[{"column","op","value"}]`, `sort` JSON `[{"column","direction"}]` | 200 `{"records", "total"}` | 401; 404 no such table; 422 unknown column or operator |
| Add a record | `POST /api/data/:module/:table` with `{"values", "flagged"?, "requestId"?}` | 201 the record (200 for a repeated `requestId`) | 401; 404; 422 a value doesn't fit, a required value is missing, a unique value is taken |
| Read a record | `GET /api/data/:module/:table/:id` | 200 | 401; 404 |
| Change a record | `PATCH /api/data/:module/:table/:id` with `{"values"?, "flagged"?, "version"?}` | 200 | 401; 404; **409** `{"error", "current"}` changed since `version`; 422 |
| Delete a record | `DELETE /api/data/:module/:table/:id` | 204 | 401; 404 |
| Tables, modules | `GET /api/tables`, `GET /api/tables/modules`, `GET /api/tables/:id`; `POST /api/tables` with `{"name", "module", "columns", "titleColumn"?}` (a new module is created) | 200 / 201 | 401; 404; 422 blank or taken name, bad column |
| Change columns | `POST /api/tables/:id/columns`; `PATCH` and `DELETE /api/tables/:id/columns/:columnId` (`dryRun` rehearses; `DELETE` needs `?confirm=<column name>`); `PUT /api/tables/:id/title-column` | 200 / 201, with what converts and what would be kept flagged | 401; 404; 422 |
| Import | `POST /api/tables/:id/import` with `{"rows", "rowNumbers", "mapping", "mode": "add" \| "update", "matchOn"?, "timeZone"?, "dryRun"}` (at most 50,000 rows; date-times without a zone are read in `timeZone`, UTC if absent) | 200 `{"added", "updated", "unchanged", "failed", "unmatched", "dryRun"}` | 401; 404; 422 |
| Your arrangement | `GET` / `PUT /api/tables/:id/view` | 200 | 401; 404 |
| Comments, history, files | `GET /api/tables/:id/records/:recordId/activity`; `POST …/comments`; `POST …/files` (multipart); `GET` / `DELETE /api/tables/files/:id` | 200 / 201 / 204 | 401; 404; 422 (a file over 10 MB) |

```sh
curl -b jar.txt 'localhost:8103/api/data/purchasing/suppliers?sort=%5B%7B%22column%22%3A%22rating%22%2C%22direction%22%3A%22desc%22%7D%5D'
curl -b jar.txt -X POST localhost:8103/api/data/purchasing/suppliers -H 'content-type: application/json' -d '{"values":{"name":"Acme Traders","rating":"5"}}'
curl -b jar.txt -X PATCH localhost:8103/api/data/purchasing/suppliers/1 -H 'content-type: application/json' -d '{"values":{"rating":4},"version":1}'
```
