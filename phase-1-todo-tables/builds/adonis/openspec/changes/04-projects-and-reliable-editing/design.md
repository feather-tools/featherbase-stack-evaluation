# Design

## Context

Changes 01–03 give one shared, signed-in list with priority and an enforced
API contract. This change groups todos into projects, gives titles clear
rules, and makes editing safe with several people and an unreliable
connection: competing edits are caught, failed saves can be retried, lost
replies don't duplicate, and a database outage is never hidden.

## Framework facilities used

| Need                                  | Facility                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Projects table, `project_id`, version | Lucid migration; Lucid model `Project` with `hasMany` todos, `Todo belongsTo` project                                       |
| Delete protection                     | A foreign key `ON DELETE RESTRICT` (the database refuses) plus a check first for a clear message                          |
| Title rules                           | VineJS: `trim`, `minLength`, `regex`, and one custom VineJS rule (`vine.createRule`) for length in characters               |
| Competing edits                       | Optimistic locking with a `version` column, checked and bumped in one `UPDATE … WHERE id = ? AND version = ?`              |
| No duplicates from lost replies       | An `Idempotency-Key` header stored in a unique column; `INSERT … ON CONFLICT DO NOTHING` through Lucid's query builder     |
| Readiness                             | `HealthChecks` from `@adonisjs/core/health` with Lucid's `DbCheck`, plus one small custom check that every migration ran    |
| Contract                              | The change 03 VineJS contract, extended (projects, `version`, `titleProblem`, `409`, `503`)                                |

## Decisions

### Projects

- `projects(id, title, created_at, updated_at)`; `todos.project_id`
  nullable, `REFERENCES projects ON DELETE RESTRICT`. Existing todos get
  `null` (no project). Projects are shared, like todos.
- API: `GET /api/projects` (each with how many todos it has),
  `POST /api/projects`, `PATCH /api/projects/:id`, `DELETE /api/projects/:id`.
  A todo gets `projectId` (number or `null`) on add and change; an unknown
  project is a `422`.
- Deleting a project that still has todos answers `409` with "“Errands”
  still has todos. Move or delete them first." and changes nothing. The
  foreign key backs this up if a todo is moved in at the same moment.
- Viewing: `project` is a list parameter next to `filter`: absent (all
  todos), a project id, or `none` (todos without a project). The counts are
  for that project. The page keeps it in the URL (`/?project=3&filter=open`)
  like the filter.
- Page: a "Projects" navigation with "All todos", "No project" and each
  project; a "New project title" field with "Create project"; for the
  project being viewed, "Rename project" and "Delete project". Each todo has
  a "Project" select (No project, then the projects) that moves it at once.
  A todo added while viewing a project goes into that project, so it doesn't
  vanish from view.

### Title rules (todos and projects)

1 to 200 characters after trimming, no line breaks inside (`\n`, `\r`,
U+2028, U+2029, U+0085, vertical tab, form feed), and no NUL. "Characters"
are what a person sees (grapheme clusters, `Intl.Segmenter`), so an emoji,
even a multi-part one like 👨‍👩‍👧, counts as one: a 200-character title with
emoji is saved exactly as typed. The error says why ("Title can't be longer
than 200 characters (this one has 201)") and the form keeps the text.

Existing todos whose titles break the rules are not changed. Each todo in
the API carries `titleProblem` (the reason, or `null`), and
`GET /api/todos/titles-to-fix` lists every such todo. The page shows them in
a "Titles to fix" list at the top, each with its Rename, until they are
fixed. Changing only the done state, priority or project of such a todo
still works: rules apply to a title only when it is sent.

### Competing edits

Each todo has a `version` (1 for existing todos) that every change
increments. `PATCH /api/todos/:id` accepts an optional `version`: when it is
sent and the todo has moved on, the answer is `409` with code
`E_EDIT_CONFLICT` and the todo as it is now (`current`), and nothing is
saved. The check and the write are one `UPDATE … WHERE version = ?`, so two
saves can't both pass.

The browser sends `version` when renaming (the edit you open and type into).
On `409` the rename editor keeps your text and shows "Someone else changed
this todo to “…”" with "Save mine anyway" (which saves with the new version)
and Cancel. If the other change didn't touch the title (say, they marked it
done), your rename is saved without asking. The done checkbox, priority and
project selects send no version: each is a single choice with nothing typed
to lose.

A save to a todo someone deleted answers `404`; the editor says "This todo
was deleted by someone else, so it can't be saved." and keeps your text;
nothing is recreated.

### Failed saves and lost replies

When a save can't reach the server (or the database is unavailable) the
form says it wasn't saved, keeps your text, and offers "Retry", which sends
the same request again. This covers adding and renaming todos and creating
and renaming projects. A failed checkbox, select or delete shows the message
at the top; choosing again retries it.

Adding sends an `Idempotency-Key` header (a UUID made once per draft, reused
by Retry, replaced after success). The key is stored with the todo in a
unique column; a second add with the same key returns the todo the first
one created (`200`) instead of adding another. A renamed retry that finds
its own earlier save (`409` whose `current` title is your text) counts as
saved. Deleting something already deleted counts as done.

### Database outage and readiness

Errors that mean the database can't be reached (connection refused or
reset, PostgreSQL's connection and shutdown codes, the connection pool
timing out) answer `503` with code `E_DATABASE_UNAVAILABLE` and "The
database is unavailable, so nothing was saved. Try again in a moment."
Other server errors stay `500`. Knex's pool opens new connections when the
database is back, so the app recovers without a restart.

`GET /health/ready` answers `200` when the database answers and every
migration on disk has run, and `503` otherwise, with each check's status and
message only (no internals). `GET /health/live` answers `200` while the
process runs.

## Hand-rolled, and why

- **Grapheme length rule.** VineJS's `maxLength` counts UTF-16 units, so an
  emoji counts as two; a small `vine.createRule` counts with
  `Intl.Segmenter`.
- **"All migrations ran" check.** Lucid has a database check but not a
  schema-state check. The custom `BaseCheck` compares the migration files
  with the `adonis_schema` table (read-only; Lucid's `getList()` would
  create the table if missing).
- **Recognising "database unavailable".** Lucid/Knex surface these as plain
  driver errors; the exception handler maps their codes to `503`.
- **Outage test.** The test makes its own database unavailable
  (`ALTER DATABASE … ALLOW_CONNECTIONS false` and ending its connections),
  then allows connections again, against a separate app process on its own
  throwaway database. PostgreSQL itself is shared on this machine, so it is
  not stopped.

## Risks / Trade-offs

- **`version` is optional in the API**, so an HTTP client that doesn't send
  it can still overwrite. Requiring it would break every existing client and
  the one-field changes above.
- **Idempotency keys are kept forever** on the todo row. Cheap at this
  scale; a cleanup can come later.
- **Counting graphemes** depends on the Unicode data in Node and the
  browser, which can differ slightly for the newest emoji.

## Built beyond the spec

| Behaviour                                                                             | Where                           | Belongs to |
| ------------------------------------------------------------------------------------- | ------------------------------- | ---------- |
| A todo added while viewing a project goes into it                                     | page                            | polish     |
| Each project shows how many todos it has                                              | projects API, page              | polish     |
| `GET /health/live`                                                                    | routes                          | polish     |
| A rename conflict that didn't touch the title saves without asking                    | rename editor                   | polish     |
| Deleting something already deleted counts as done                                     | page                            | polish     |
| A title with a line break inside is refused with its own message              | `app/validators/title.ts`       | 04 (title rules; the scenario covers length) |
| An Idempotency-Key that isn't a UUID is refused                               | `TodosController`               | polish     |
| Moving a todo to a project that doesn't exist is refused (`422`)              | `app/validators/todo.ts`        | polish     |
| Edited text after a failed add is a new todo (a new idempotency key)          | `NewTodoForm`                   | polish     |
| A page loaded while the database is down shows a "database is unavailable" page (`503`) with "Try again" | `app/exceptions/handler.ts`, `errors/database_unavailable` | 04 ("An unavailable database is never hidden"; the scenario covers saving) |
| A missing migration makes readiness say not ready                             | `MigrationsCheck`               | 04 (readiness; the scenario covers the database being down) |
| A `projectId`, `version` or project view beyond the integer range is a client error (or an empty view) | validators, `projectScope` | polish |
