# Project management, from Todos to a declarative application

Start with a simple shared Todo list. Evolve it into a project-management application, then extract reusable application behavior into a framework and use that framework to add Milestones.

## Product evolution

These changes are ordered and cumulative. Each introduces only its own scope; later features are not prerequisites for the first working application. Existing data and behavior carry forward.

| Change                                                                                            | Product outcome                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [1. Basic Todos](openspec/changes/01-basic-todos/proposal.md)                                     | Add, rename, delete and complete todos; filter all/open/done with counts; todos are kept.                                                                                    |
| [2. Users](openspec/changes/02-users/proposal.md)                                                 | Sign up, sign in and out; one shared list that shows who created and last changed each todo.                                                                                 |
| [3. Priority and API contracts](openspec/changes/03-task-priority-and-contracts/proposal.md)      | Priority on todos (existing become normal); a published, enforced API contract; migrations that keep existing data.                                                          |
| [4. Projects and reliable editing](openspec/changes/04-projects-and-reliable-editing/proposal.md) | Projects and title rules; competing edits caught; failed or lost saves retried without loss or duplicates.                                                                   |
| [5. Everyday usability](openspec/changes/05-keyboard-and-ui-polish/proposal.md)                   | Keyboard and focus, current-only feedback, phone to desktop and 200% zoom, screen readers.                                                                                   |
| [6. App layout and look](openspec/changes/06-app-layout/proposal.md)                              | A full-height sidebar, My tasks and All tasks, a Projects page, starred projects as tabs, a priority badge, easy moves, an account menu with light/dark.                     |
| [7. Tables](openspec/changes/07-tables/proposal.md)                                               | Tables from Excel or on screen, in modules; change columns safely; an Excel-like grid, record forms with comments and history, import and export.                            |
| [8. Rebuild on tables, then Milestones](openspec/changes/08-rebuild-on-tables/proposal.md)        | Todos and projects defined as tables with everything working as before; rules the table engine can't express as named extensions; Milestones added through the table engine. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
npm ci
npm run spec:check
```

## The application (AdonisJS + React)

This implementation uses AdonisJS 7 with the official React (Inertia) starter kit, PostgreSQL 17 and Vite. Implemented: changes 01 (Basic Todos), 02 (Users), 03 (Priority and API contracts), 04 (Projects and reliable editing), 05 (Everyday usability) and 06 (App layout and look, built with shadcn/ui and Tailwind CSS). Design decisions are in each change's `design.md` ([01](openspec/changes/01-basic-todos/design.md), [02](openspec/changes/02-users/design.md), [03](openspec/changes/03-task-priority-and-contracts/design.md), [04](openspec/changes/04-projects-and-reliable-editing/design.md), [05](openspec/changes/05-keyboard-and-ui-polish/design.md), [06](openspec/changes/06-app-layout/design.md)). Which framework facility covers each need: [FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md).

### Requirements

- Node.js 24 or later, npm 11
- PostgreSQL 17 reachable on `localhost:5432`, with a login that can create databases (the tests create and drop their own)

### Setup

From a fresh checkout to a running app:

1. Install the locked dependencies:

   ```sh
   npm ci
   ```

2. Install the browser the browser tests use (once per machine):

   ```sh
   npx playwright install chromium
   ```

3. Create your `.env` and generate the app key:

   ```sh
   cp .env.example .env
   node ace generate:key
   ```

4. **Set `DATABASE_URL`.** Open `.env` and fill in the empty `DATABASE_URL=` line with your development database:

   ```ini
   DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/todo_adonis_dev
   ```

   If you skip this, the app and `node ace` commands stop with `Missing environment variable "DATABASE_URL"`, and `npm test` with `DATABASE_URL is not set`. `.env` is gitignored, so credentials stay out of source. `DATABASE_URL` is declared a secret, so AdonisJS keeps it out of logs.

5. Create that database if it doesn't exist yet:

   ```sh
   createdb todo_adonis_dev
   ```

6. Create the tables:

   ```sh
   npm run migrate
   ```

7. Start the app at http://localhost:8101 (the `PORT` in `.env`), then choose **Create an account**:

   ```sh
   npm run dev
   ```

To confirm everything works, run `npm run check` and `npm test`.

### Commands

| Purpose                                     | Command                                               |
| ------------------------------------------- | ----------------------------------------------------- |
| Install locked dependencies                 | `npm ci`                                              |
| Migrate the database in `DATABASE_URL`      | `npm run migrate`                                     |
| Develop (hot reload, http://localhost:8101) | `npm run dev`                                         |
| Check: types, lint, spec validation         | `npm run check`                                       |
| Test: all suites                            | `npm test`                                            |
| Test one suite                              | `node ace test functional` or `node ace test browser` |
| Build for production (into `build/`)        | `npm run build`                                       |
| Start the production build                  | see below                                             |

Migrations run only when you ask. Starting the server never migrates, resets or seeds data.

**Upgrading a database that already holds data** (development or real) is the same command, `npm run migrate` (or `node ace migration:run --force` in the production build). It applies only the migrations that database hasn't had yet, and keeps every existing record: for example, change 03 gives every existing todo the priority `normal` and changes nothing else. Running it again changes nothing. Each migration runs in one transaction, so a run that fails leaves the database as it was; fix the cause and run it again. See which migrations a database has had with `node ace migration:status`.

**After changing routes**, run `npm run dev` once: the dev server regenerates the typed API client (`.adonisjs/client/registry`, committed so a fresh checkout type-checks) from the routes, and the browser code's types follow.

**Tests** never touch the database in `DATABASE_URL`. Each run creates a throwaway database named `todo_adonis_t_<time>_<random>` on the same server, migrates it, and drops it at the end; upgrade tests create and drop one more of their own. It also serves the app on a free port, so tests can run while `npm run dev` is up. Most tests run inside a transaction that is rolled back. The restart test runs the real server as a separate process.

**Production start against the real database** (the kit's standard layout: the build is a self-contained app). Put the real database in `DATABASE_URL`:

```sh
npm run build
cd build
npm ci --omit=dev
cp ../.env .env                   # then set DATABASE_URL (real database), NODE_ENV=production and PORT in build/.env
node ace migration:run --force    # the separate upgrade step; --force is required when NODE_ENV=production
node bin/server.js                # serves on PORT (8101)
```

Variables set in the shell win over `.env`: if your shell exports `DATABASE_URL`, the app uses that database instead. Stop the server with Ctrl+C or `SIGTERM`; it shuts down gracefully.

### Using the app

**The layout.** A full-height sidebar holds the app name, **My tasks** (your personal tasks, those in no project), **All tasks** (everything, each labelled with its project or "My tasks"), **Projects**, and every project with its number of open tasks. The top bar, beside it, holds your account button (a round avatar with your initials): its menu shows your email, **Switch to dark theme** / **Switch to light theme** (remembered on this browser) and **Sign out**. Inside the body, from the top: your starred projects as tabs, the view's title with All/Open/Done and their counts, the add box and the list. Below 768 px wide the sidebar folds into **Open menu**. Each view has its own address: `/` (My tasks), `/all`, `/projects`, `/projects/<id>`, each with `?filter=open` or `?filter=done`.

**Tasks.** A task added in My tasks or All tasks has no project; one added while viewing a project goes into it. Each row has one round **Done** check; its **Select** box appears when you hover or focus the row, and stays on every row while any task is selected. The priority badge (**High** with a flag, **Normal**, **Low** with a down arrow) changes to the next level when you choose it (Low → Normal → High → Low); open high-priority tasks stand out with a red bar. A new task is Normal unless you pick another in "New todo priority". Priority doesn't change the order. **Task actions** (⋯) holds Rename, Priority, Move to (My tasks or a project) and Delete; double-clicking a title also renames it.

**Moving tasks.** Choose Move to in a task's actions menu, drag the task onto My tasks or a project in the sidebar, or select several and use **Move selected to**. Moving changes only the project.

**Projects.** The Projects page lists every project with its open and done counts; **New project** creates one. Star a project (☆ beside it in the sidebar, on the Projects page or on its own page) to pin it as a tab; stars are yours alone and stay across sign-ins, and closing a tab unstars it. A project's **Project actions** (⋯) renames it, or deletes it once it has no tasks.

**Titles** (todos and projects) are 1 to 200 characters after trimming, where an emoji counts as one character, with no line breaks inside. A title that breaks the rules isn't saved, the message says why, and your text stays in the field. Todos saved before these rules whose titles break them are listed under "Titles to fix" at the top, unchanged, until you rename them.

**Editing safely.** If someone else renamed a todo while you were renaming it, your save is refused: you see their title next to yours, keep your text, and can choose "Save mine anyway". A save to a todo someone deleted says so and keeps your text. If a save can't reach the server, or the database is unavailable, you're told it wasn't saved, your text stays, and "Retry" sends it again; retrying an add whose reply was lost never adds it twice. A page loaded while the database is unavailable says so (`503`) and offers "Try again". A second change to a todo made while the first is saving is saved after it; "Saved" shows only once both are. What you type into "New todo title" while an add is saving stays in the field.

Everyone signs up with an email and a password (8 to 32 characters) and then sees the one shared list. Emails are compared without case. Each todo shows who added it and who last changed it (renaming or marking done); todos from before accounts show neither. Without signing in, `/` sends you to `/login`, and the API answers `401`. Passwords are stored only as scrypt hashes and never appear in a response.

### Keyboard, screens and screen readers

- **Keyboard.** Everything works with Tab, Shift+Tab, Enter, Space and Escape, in reading order, with a visible outline on the focused control. After adding, focus stays in "New todo title"; after saving or cancelling a rename (or saving anyway after a conflict), it is on that todo's Task actions (or, if someone deleted that todo meanwhile, the next todo's, else "New todo title"); after deleting or moving a todo, or a change that takes it out of the view, it moves to the same control on the next todo (else the previous one, else "New todo title"); after moving several, it is in "New todo title"; after closing a tab, it is on the next tab's close button (else the previous one's, else the view's title); when a save, sign-up or sign-in doesn't go through, it is in the field the message is about.
- **Feedback.** One status line under the add form says "Saving…" and then "Saved" (or "Moved … to …"); the next change replaces it and a failure clears it. Errors appear next to what they are about: under the field, or inside the todo's row for its check, badge and actions. Rows, menus and the status text fade in briefly; with "reduce motion" set on your system, nothing animates.
- **Screens.** From 320 to 1440 pixels wide and at 200% zoom, rows and forms wrap instead of scrolling sideways, and long titles wrap. Screenshots of change 06: [desktop, 1440 px](docs/screenshots/06-desktop-1440.png), [phone, 390 px](docs/screenshots/06-phone-390.png), [phone with the sidebar open](docs/screenshots/06-phone-390-menu.png), and dark: [desktop](docs/screenshots/06-desktop-1440-dark.png), [phone](docs/screenshots/06-phone-390-dark.png).
- **Screen readers.** Every control has a name ("My tasks", "All tasks", "Projects", each project by name with its open count as description, "Star Home" / "Unstar Home", "Task actions", "Priority: High", "Select", "Move selected to", "Open menu", "Account menu"); the Done state, the chosen view, tab and filter (`aria-current`) and each star (`aria-pressed`) are exposed; each error is one alert tied to its field, and outcomes come from one polite status line.

**What was checked, and how.** Automated, in `tests/browser/usability.spec.ts` and `tests/browser/app_layout.spec.ts` (Chromium through Playwright): keyboard-only flows with real key presses (menus included) and where focus lands after every action; no sideways scrolling and every control on screen at 320, 390, 720 and 1440 px, the 720 px run standing in for 1440 px at 200% zoom; axe-core, with the WCAG 2.2 A and AA rules (target size included) and its best practices, finding no violations on the sign-in, sign-up, list and Projects pages in their main states (done, high and low tasks, a selection, the tabs, and each open menu), light and dark. By hand: the pages were looked at in Chromium at 390 and 1440 px, light and dark (the screenshots above). **Not checked:** no real screen reader (VoiceOver, NVDA, JAWS or TalkBack) was used, real browser zoom wasn't tried (only a narrower window), no real phone or tablet, and no browser other than Chromium. Passing axe-core isn't proof that the page is pleasant with a screen reader, and nothing here is an accessibility certification.

### Health

- `GET /health/ready`: `200 { "ready": true, … }` when the database answers and every migration has run; `503 { "ready": false, … }` otherwise. Point a load balancer or monitor here.
- `GET /health/live`: `200` while the process runs.

### The API contract

The API is published as an **OpenAPI 3.1 document at `GET /api/openapi.json`** (no sign-in needed), e.g. `curl http://localhost:8101/api/openapi.json`. It lists every operation, its inputs, every response and error with its JSON schema, and how to sign in. Every request is checked against it (a bad one gets a `4xx` and nothing is saved), and every response is checked on the way out: a response that would break it becomes a `500` instead. Unknown fields in a request are ignored.

### HTTP operations

The browser UI is at `/` (My tasks), `/all` (All tasks), `/projects` and `/projects/<id>`, each list with `?filter=open` or `?filter=done`; `/signup` and `/login` are the account pages. Everything goes through this JSON API, which the pages also use:

| Operation              | Request                                                                          | Success                                                                   | Errors                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Sign up                | `POST /api/signup` with `{ "email", "password" }`                                | `201 { "data": User }`, and signed in                                     | `422` email taken or invalid, password too short or long                                 |
| Sign in                | `POST /api/session` with `{ "email", "password" }`                               | `200 { "data": User }`, and signed in                                     | `400` the email or password is wrong                                                     |
| Sign out               | `DELETE /api/session`                                                            | `204`                                                                     | `401` not signed in                                                                      |
| List                   | `GET /api/todos?filter=all\|open\|done&project=<id>\|none` (defaults: all todos) | `200 { "data": Todo[], "meta": { "counts": { "all", "open", "done" } } }` | `401` not signed in, `422` unknown filter                                                |
| Add                    | `POST /api/todos` with `{ "title": string }`                                     | `201 { "data": Todo }`                                                    | `401`, `422` blank or missing title, or a NUL character                                  |
| Rename and/or complete | `PATCH /api/todos/:id` with `{ "title"?: string, "done"?: boolean }`             | `200 { "data": Todo }`                                                    | `401`, `404` no such todo, `422` blank title, NUL character or non-boolean `done`        |
| Delete                 | `DELETE /api/todos/:id`                                                          | `204`                                                                     | `401`, `404` no such todo                                                                |
| Move several           | `POST /api/todos/move` with `{ "ids": number[], "projectId": number \| null }`   | `200 { "data": Todo[] }`; only the project changes                        | `401`, `404` an id is no todo (none moved), `422` no ids, a repeated id, no such project |
| My starred projects    | `GET /api/stars`                                                                 | `200 { "data": Project[] }`, in the order I starred them                  | `401`                                                                                    |
| Star, unstar a project | `PUT` / `DELETE /api/projects/:id/star`                                          | `204` (starring twice keeps one star)                                     | `401`, `404` no such project                                                             |

- `User` is `{ "id": number, "email": string }`.
- `Priority` is `"low"`, `"normal"` or `"high"`.
- `Todo` is `{ "id": number, "title": string, "done": boolean, "priority": Priority, "createdAt": string, "updatedAt": string, "createdBy": User | null, "lastChangedBy": User | null, "projectId": number | null, "version": number, "titleProblem": string | null }`, with timestamps in ISO 8601. `version` goes up with every change; send it back on `PATCH` to be refused (`409`, with the todo as it is now in `current`) instead of overwriting someone else's change. `titleProblem` says why an old title breaks the title rules.
- `Project` is `{ "id": number, "title": string, "todoCount": number, "openCount": number, "doneCount": number, "createdAt": string, "updatedAt": string }`. Projects are listed, created, renamed and deleted at `GET`/`POST /api/projects` and `PATCH`/`DELETE /api/projects/:id` (see `/api/openapi.json`).
- Stars are per person: `GET /api/stars` lists only yours.
- **Retrying safely:** send `Idempotency-Key: <a new UUID>` with each add, and the same key when you retry it; a retry after a lost reply returns the todo already added (`200`) instead of adding another.
- The list is newest first (`createdAt` descending). Renaming or completing a todo doesn't move it.
- Titles are trimmed of whitespace (spaces, tabs, line breaks) at either end; a title with nothing left, or containing a NUL character, is rejected (`422`).
- Errors are JSON and never include internals such as SQL or stack traces:
  - validation errors: `{ "errors": [{ "message", "rule", "field" }] }`
  - other client errors: `{ "errors": [{ "message", "code" }] }`, e.g. `E_UNAUTHORIZED_ACCESS`, `E_INVALID_CREDENTIALS`, `E_ROW_NOT_FOUND` or `E_BAD_CSRF_TOKEN`
  - malformed JSON (or JSON that isn't an object or array): `400 { "errors": [{ "message": "The request body isn't valid JSON" }] }`
  - server errors: `500 { "errors": [{ "message": "Internal server error" }] }`; the details go to the server log
  - database unavailable: `503 { "errors": [{ "message": "The database is unavailable, so nothing was saved. Try again in a moment.", "code": "E_DATABASE_UNAVAILABLE" }] }`; saving works again once it is back, without restarting the app

**Signing in with an HTTP client.** The API uses the same session cookie as the browser. Requests that change data (`POST`, `PATCH`, `DELETE`, signing in included) need a CSRF token. Make any request once to receive the `XSRF-TOKEN` cookie and a session cookie, then send the cookies back with the URL-decoded token in an `X-XSRF-TOKEN` header. With curl, keep the cookies in a file (`-b`/`-c`), because signing in changes the session cookie:

```sh
curl -s -c cookies.txt -o /dev/null http://localhost:8101/login
XSRF=$(node -e "const line = require('fs').readFileSync('cookies.txt', 'utf8').split('\n').find((l) => l.includes('XSRF-TOKEN')); console.log(decodeURIComponent(line.split('\t')[6]))")
api() { curl -s -b cookies.txt -c cookies.txt -H "X-XSRF-TOKEN: $XSRF" -H 'content-type: application/json' "$@"; }

api -d '{"email":"me@example.com","password":"correct horse"}' http://localhost:8101/api/signup
# or, with an existing account:
api -d '{"email":"me@example.com","password":"correct horse"}' http://localhost:8101/api/session

api -H "Idempotency-Key: $(uuidgen)" -d '{"title":"Buy milk"}' http://localhost:8101/api/todos
api -d '{"title":"Errands"}' http://localhost:8101/api/projects
api -X PATCH -d '{"projectId":1}' http://localhost:8101/api/todos/1
api 'http://localhost:8101/api/todos?project=1&filter=open'
api -X PATCH -d '{"done":true,"priority":"high"}' http://localhost:8101/api/todos/1
api 'http://localhost:8101/api/todos?filter=done'
api -X DELETE http://localhost:8101/api/todos/1
api -X DELETE http://localhost:8101/api/session
```

### Database

- `projects`: `id`, `title` (text), `created_at`, `updated_at`.
- `project_stars`: `user_id` and `project_id` (together the primary key: one star per person per project; deleting either removes the star), `created_at` (the tab order).
- `todos`: `id`, `title` (text), `done` (boolean, default false), `priority` (text: low, normal or high; default normal), `project_id` (nullable, referencing `projects`; a project with todos can't be deleted), `version` (integer, from 1), `idempotency_key` (unique, nullable), `created_by_id` and `last_changed_by_id` (nullable, referencing `users`), `created_at` and `updated_at` (timestamptz). Created by the migrations in `database/migrations`.
- `users`: `id`, `email` (unique), `password` (scrypt hash), `full_name` (unused), `created_at`, `updated_at`.
- Lucid regenerates `database/schema.ts` from the database after each migration.
