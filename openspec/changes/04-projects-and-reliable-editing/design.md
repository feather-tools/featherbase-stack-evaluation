# Design

## Context

After change 03 the API has one contract (Elysia schemas → OpenAPI, request
and response checks, Eden types) and safe migrations. This change adds
projects, one title rule for todos and projects, and makes editing hold up
under competing edits, dropped connections, lost replies and a database
outage. The real database already holds a 224-character title, which the new
rule must list, not change.

## Decisions

### Projects

- Table `projects(id, name, created_at, request_id)`; `todos.project_id` →
  `projects` with `ON DELETE RESTRICT`, so the database itself refuses to
  delete a project that still has todos, even if two requests race.
- API: `GET/POST /api/projects`, `PATCH/DELETE /api/projects/:id`. A todo
  carries `projectId` (number or `null`); add and change accept it. An unknown
  `projectId` → 422 "That project doesn't exist" (the foreign-key violation,
  mapped).
- Deleting a project with todos → 409 "This project still has todos: move or
  delete them first"; nothing changes. Checked with a count first for the
  message, and the foreign key guarantees it.
- Browser: a "Projects" navigation with "All projects", "No project" and each
  project (the selected one is `aria-pressed`). The All / Open / Done filters
  and their counts apply within the chosen project. "New project name" +
  "Create project"; with a project chosen, "Rename project" and "Delete
  project". Each todo row has a "Project" select to move it or take it out.
  A todo added while a project is chosen goes into that project.

### Title rules (todos and projects)

`src/shared/title.ts`, used by server and browser alike:

- Trim Unicode `White_Space` at both ends (`\p{White_Space}`, which also
  covers NEL, unlike `String.prototype.trim`).
- Count **user-perceived characters** (grapheme clusters, `Intl.Segmenter`),
  so a family emoji built from five code points is one character. 1 to 200.
- No line breaks inside (LF, CR, VT, FF, NEL, LS, PS) and no NUL (PostgreSQL
  can't store it; change 01).
- `titleProblem(text)` returns a message or `null`, such as "Title is too
  long: 201 characters, at most 200".

On the server it is a TypeBox format registered through Elysia's own
`elysia/type-system` export (`FormatRegistry.Set('title', …)`), so the rule is
part of each route's schema and runs with request validation. The route's
`error` function turns the failure into the specific message. JSON Schema's
`maxLength` can't be used: TypeBox counts UTF-16 units, so 200 emoji would
count as 400. The document describes the rule in words instead.

**Existing titles that break the rules** are left as they are. Every todo in
the API carries `titleProblem` (a message or `null`), computed with the same
function when read. The browser lists them under "Titles to fix" and shows the
problem in the row. Changing only done, priority or project doesn't
re-validate the title, so such a todo stays fully usable until someone renames
it.

### Competing edits

- `todos.version` (integer, starts at 1, +1 on every change).
- `PATCH /api/todos/:id` must include `version` when it changes the title (the
  version seen when the rename started); with other fields it is optional and
  checked if given. The update is one `UPDATE … WHERE id = $1 AND version = $2`.
- No row updated: if the todo is gone → 404. If it exists with another
  version → 409 `{error, current}`, where `current` is the todo as it now is
  (title, who last changed it). **Except** when the todo already holds exactly
  the requested values: then it answers 200 with the todo. That makes a retry
  after a lost reply succeed instead of reporting a conflict with oneself.
- Browser: on 409 the rename field stays open with my text, and next to it
  "Changed by sam@example.com to: Buy oat milk", with **Save mine anyway**
  (saves again with the current version) and Cancel. On 404: "This todo no
  longer exists. Your text is kept here." Nothing is recreated.
- Done, priority and project changes are one click, not an edit that was
  "opened", so they send no version: the last click wins. This avoids a
  conflict when someone clicks Done twice quickly.

### Failed saves and lost replies

- **Retry.** When a rename or add fails (no connection, 5xx), the browser
  keeps the text, shows "Not saved: …" with the reason, and a **Retry**
  button that repeats the same request. A title the server rejects (422)
  shows the reason without Retry: the text has to change first. Eden reports
  a failed connection as status 503 *with no response*, which is how the
  browser tells it from the server's own 503.
- **No duplicates.** Adds carry a `requestId` (a UUID the browser makes once
  per typed todo, kept across retries). `todos.request_id` and
  `projects.request_id` are unique; the insert is `ON CONFLICT (request_id) DO
  NOTHING`, and a repeat returns the row the first attempt created, with the
  same 201. Renames are safe to repeat thanks to the "already holds the
  values" rule above. Deleting twice gives 404 on the second try, which the
  browser treats as done.

### Database outage and readiness

- Bun's Postgres client fails fast while the database is gone and reconnects
  by itself afterwards (probed: `ERR_POSTGRES_CONNECTION_CLOSED`, then success
  once it returns). `onError` maps connection errors (`ERR_POSTGRES_CONNECTION_*`,
  `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`) to **503** "Can't save right now:
  the database is unavailable. Try again shortly."; other failures stay 500.
  Nothing is cached or queued, so nothing pretends to be saved.
- `GET /api/health/ready` → 200 `{ready: true}` only if the database answers
  and its latest applied migration is the newest in `drizzle/`; otherwise 503
  `{ready: false, reason}`. No sign-in needed. The browser tests' server
  start waits on it.
- Tests take the database away with a TCP proxy (`tests/support/db-proxy.ts`)
  between the app and PostgreSQL. Stopping the shared PostgreSQL server would
  also stop the real database and other people's work.

### Corrected after verification (2026-09-29)

- **Ids are bounded whole numbers.** Every id in a path or body was a
  `t.Number()`: `projectId: 2.6` was rounded by PostgreSQL into project 3,
  and `9223372036854775808` or `1e30` reached the database and answered 500.
  Ids are now `t.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })`
  (the columns are `bigint` read as JS numbers, so larger ones can't be
  represented) and `version` is 1 to 2147483647 (`integer`). Anything else is
  422: "Project must be a project id or null", "Todo id / Project id must be
  a whole number from 1 to 9007199254740991", "Version must be a whole number
  from 1". A whole number naming no project is still 422 "That project
  doesn't exist". Inside `t.Nullable` Elysia reports the outer schema's
  message, so the project id's message is on both.
- **Typing during an add is kept.** The field stays editable while an add
  saves; the reply used to clear it, erasing the next todo being typed. It
  now clears the title (and resets the priority) only if they still hold what
  was sent.
- **An outage when the page opens is shown.** The browser treated any failed
  "who am I" check as signed out and showed the sign-in form. Now only 401
  means signed out; a 503 says "The database is unavailable, so the app can’t
  load your todos right now. Nothing is lost. Try again shortly." (other
  failures and no connection say so too) with a **Try again** button that
  checks again.

### Storage (migration `0003`)

`projects`; `todos.project_id` (nullable, restrict), `todos.version` (default
1), `todos.request_id` (nullable, unique). Existing todos get no project,
version 1, no request id. No title is touched.

## Facilities

| Capability | Facility | Native / custom |
|---|---|---|
| Title rule in the contract | TypeBox format via `elysia/type-system` `FormatRegistry` | native |
| Grapheme counting | `Intl.Segmenter` (Bun and browsers) | native (platform) |
| Conditional update, idempotent insert | Drizzle `update … where(and(eq(id), eq(version)))`, `onConflictDoNothing({ target: requestId })` | native (ecosystem) |
| Delete protection | PostgreSQL foreign key `ON DELETE RESTRICT` (Drizzle `references`) | native |
| Outage → 503 | `onError` mapping on the Postgres error code | custom mapping |
| Readiness | a route comparing `drizzle.__drizzle_migrations` with `readMigrationFiles` | custom (Elysia has no health check) |
| Request ids | `crypto.randomUUID()` in the browser | native (platform) |
| Database outage in tests | TCP proxy with `node:net` | custom |

## Trade-offs

- **Version only for renames.** Stricter checks on every field would turn
  quick double clicks into conflicts. Renaming is where overwriting someone's
  work loses typing.
- **Projects rename last-write-wins.** The spec's competing-edit scenarios are
  about todos; project names are short and seen by everyone at once. Known
  gap.
- **Deleting a todo isn't version-checked.** Deleting something someone just
  renamed deletes it; nobody's typing is lost. Known gap.
- **`titleProblem` is computed on every read.** Cheap (≤ a few hundred
  graphemes each) and it can't go stale when the rule changes.

## Built beyond the spec

- A todo added while a project is chosen goes into that project. Polish.
- "Titles to fix" lists every rule failure (blank, too long, line breaks),
  each with its reason; the row shows the same reason.
- Retry and the conflict view also apply to Add (retry) and to done /
  priority / project changes (the row says it wasn't saved and goes back).
- `GET /api/health/ready` needs no sign-in (operators and load balancers call
  it). Its `reason` text is short and names no internals.
- Project names can repeat; nothing in the spec forbids it (logged).
- The 409 body includes the current todo so the browser can show "their
  version" without another request.
- **Try again** on the "database unavailable" page, and keeping a priority
  chosen for the next todo while an add saves. Polish.
