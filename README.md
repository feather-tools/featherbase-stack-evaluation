# Project management, from Todos to a declarative application

Start with a simple shared Todo list. Evolve it into a project-management application, then extract reusable application behavior into a framework and use that framework to add Milestones.

## Product evolution

These changes are ordered and cumulative. Each introduces only its own scope; later features are not prerequisites for the first working application. Existing data and behavior carry forward.

| Change                                                                                                     | Product outcome                                                                                                       |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [1. Basic Todos](openspec/changes/01-basic-todos/proposal.md)                                              | Add, rename, delete and complete todos; filter all/open/done with counts; todos are kept.                             |
| [2. Users](openspec/changes/02-users/proposal.md)                                                          | Sign up, sign in and out; one shared list that shows who created and last changed each todo.                          |
| [3. Priority and API contracts](openspec/changes/03-task-priority-and-contracts/proposal.md)               | Introduce priority, then require it without losing existing data; provide typed, validated APIs.                      |
| [4. Projects and reliable editing](openspec/changes/04-projects-and-reliable-editing/proposal.md)          | Organize Todos into Projects and recover safely from conflicting or failed edits.                                     |
| [5. Everyday usability](openspec/changes/05-keyboard-and-ui-polish/proposal.md)                            | Consistent keyboard behavior, focus, feedback, accessibility and responsive layouts.                                  |
| [6. Declarative application and Milestones](openspec/changes/06-declarative-project-framework/proposal.md) | Define the existing app declaratively, provide named extension points and add Project Milestones using the framework. |

Each change contains a proposal, behavior specifications, technical design and implementation tasks. [Engineering requirements](ENGINEERING.md) describe shared constraints and when they begin to apply. The numbered changes describe planned product increments, not an already implemented application. `openspec/specs/` receives the implemented specifications through the normal OpenSpec lifecycle.

Personal lists — each person seeing only their own todos — are planned as a final change after Milestones. Guests, permissions, assignments, scheduling and task dependencies are not included; they can be introduced through subsequent product changes.

## Validate the documents

```sh
npm ci
npm run spec:check
```

## The application (AdonisJS + React)

This implementation uses AdonisJS 7 with the official React (Inertia) starter kit, PostgreSQL 17 and Vite. Change 01 (Basic Todos) is implemented. Design decisions: [change 01 design](openspec/changes/01-basic-todos/design.md). Which framework facility covers each need: [FRAMEWORK-USAGE.md](FRAMEWORK-USAGE.md).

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

7. Start the app at http://localhost:8101:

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

**Tests** never touch the database in `DATABASE_URL`. Each run creates a throwaway database named `todo_adonis_t_<time>_<random>` on the same server, migrates it, and drops it at the end. It also serves the app on a free port, so tests can run while `npm run dev` is up. Most tests run inside a transaction that is rolled back. The restart test runs the real server as a separate process.

**Production start** (the kit's standard layout: the build is a self-contained app):

```sh
npm run build
cd build
npm ci --omit=dev
cp ../.env .env   # or provide the variables from .env.example another way
export NODE_ENV=production        # or set it in build/.env
node ace migration:run --force    # --force is required when NODE_ENV=production
node bin/server.js                # serves on PORT (8101)
```

Stop it with Ctrl+C or `SIGTERM`; it shuts down gracefully.

### HTTP operations

The browser UI is at `/` (`/?filter=open`, `/?filter=done` for the filtered views). All changes go through this JSON API, which the page also uses:

| Operation              | Request                                                              | Success                                                                   | Errors                                                                     |
| ---------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| List                   | `GET /api/todos?filter=all\|open\|done` (default `all`)              | `200 { "data": Todo[], "meta": { "counts": { "all", "open", "done" } } }` | `422` unknown filter                                                       |
| Add                    | `POST /api/todos` with `{ "title": string }`                         | `201 { "data": Todo }`                                                    | `422` blank or missing title, or a NUL character                           |
| Rename and/or complete | `PATCH /api/todos/:id` with `{ "title"?: string, "done"?: boolean }` | `200 { "data": Todo }`                                                    | `404` no such todo, `422` blank title, NUL character or non-boolean `done` |
| Delete                 | `DELETE /api/todos/:id`                                              | `204`                                                                     | `404` no such todo                                                         |

- `Todo` is `{ "id": number, "title": string, "done": boolean, "createdAt": string, "updatedAt": string }`, with timestamps in ISO 8601.
- The list is newest first (`createdAt` descending). Renaming or completing a todo doesn't move it.
- Titles are trimmed of whitespace (spaces, tabs, line breaks) at either end; a title with nothing left, or containing a NUL character, is rejected (`422`).
- Errors are JSON and never include internals such as SQL or stack traces:
  - validation errors: `{ "errors": [{ "message", "rule", "field" }] }`
  - other client errors: `{ "errors": [{ "message", "code" }] }`, e.g. `E_ROW_NOT_FOUND` or `E_BAD_CSRF_TOKEN`
  - malformed JSON: `400 { "errors": [{ "message": "The request body isn't valid JSON" }] }`
  - server errors: `500 { "errors": [{ "message": "Internal server error" }] }`; the details go to the server log

**CSRF.** Requests that change data (`POST`, `PATCH`, `DELETE`) need a CSRF token, as in the browser. Fetch any page once to receive the `XSRF-TOKEN` cookie and a session cookie. Then send the cookies back, with the URL-decoded token in an `X-XSRF-TOKEN` header:

```sh
curl -s -c cookies.txt -o /dev/null http://localhost:8101/
XSRF=$(node -e "const line = require('fs').readFileSync('cookies.txt', 'utf8').split('\n').find((l) => l.includes('XSRF-TOKEN')); console.log(decodeURIComponent(line.split('\t')[6]))")

curl -s -b cookies.txt -H "X-XSRF-TOKEN: $XSRF" -H 'content-type: application/json' \
  -d '{"title":"Buy milk"}' http://localhost:8101/api/todos
curl -s -b cookies.txt -H "X-XSRF-TOKEN: $XSRF" -H 'content-type: application/json' \
  -X PATCH -d '{"done":true}' http://localhost:8101/api/todos/1
curl -s 'http://localhost:8101/api/todos?filter=done'
curl -s -b cookies.txt -H "X-XSRF-TOKEN: $XSRF" -X DELETE http://localhost:8101/api/todos/1
```

`GET` requests need no token.

**Not yet available:** the starter kit's `/signup`, `/login`, `/logout` and `/dashboard` answer `404` until change 02 (Users).

### Database

- One table, `todos`, created by the migrations in `database/migrations`: `id`, `title` (text), `done` (boolean, default false), `created_at` and `updated_at` (timestamptz).
- The kit's `users` table is also created. Change 01 doesn't use it.
- Lucid regenerates `database/schema.ts` from the database after each migration.
