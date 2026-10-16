# Design

Recorded before building, 2026-09-29, after probing how `encore run`
behaves when its Postgres container stops.

## Facilities

| Capability | Facility | Native / custom |
| --- | --- | --- |
| Projects and the new columns | `4_projects_and_reliable_editing.up.sql`; applied by `npm run migrate` in production | native files, change 03's runner |
| Endpoints | `api()` for projects, `GET /ready`, `GET /todos/title-problems` | native |
| Idempotency key | `Idempotency-Key: Header<"Idempotency-Key">` on create and change requests; the generated client passes it as a field | native (typed header) + custom rule |
| Expected version | `version: number` required in `PATCH /todos/:id`; Encore rejects a missing one with `400` | native validation, custom rule |
| Conflict answer | `APIError.aborted(…).withDetails({ current })` → `409 aborted` with the todo as it is now | native |
| Title rules | `cleanTitle` counts Unicode code points after trimming, rejects line breaks; `invalid_argument` with `details.rule` | custom (Encore validators run before trimming and can't count "characters after trimming") |
| Database outage | A cached `SELECT 1` probe with a 2-second limit, checked by the auth handler and the service middleware before any work; `APIError.unavailable` (`503`) | custom (see below) |
| Readiness | `GET /ready`: a fresh probe plus `schema_migrations` at the version this build expects | custom (Encore's `/__encore/healthz` only says the process is up) |

## Projects

- `projects (id, title, created_by, create_key)`, shared like todos. Todos
  get a nullable `project_id` referencing it with `ON DELETE RESTRICT`, so
  the database itself refuses to orphan todos. Existing todos start with
  none.
- `GET /projects`, `POST /projects`, `PATCH /projects/:id` (rename),
  `DELETE /projects/:id`. Deleting a project with todos answers `400
  failed_precondition` "This project still has todos. Move or delete them
  first." and changes nothing.
- A todo's project is set with `projectId` on add and change (`null` takes
  it out). A project that doesn't exist (for example deleted meanwhile) is
  `400 failed_precondition`.
- Viewing by project happens in the browser over the full list, like the
  All/Open/Done filters: "All projects", "No project", or one project,
  combined with the filters, and the counts are for that selection. Adding
  a todo while a project is selected puts it in that project, so it stays in
  view.
- Project titles are not unique (the spec doesn't ask); projects have no
  version (the spec's competing-edit rules name todos).

## Title rules

1 to 200 characters after trimming, no line breaks (`\n`, `\r`, `\v`,
`\f`, U+0085, U+2028, U+2029) inside; NUL is still rejected by Encore.
"Characters" are Unicode code points, as Postgres's `char_length` counts
them, so an emoji like 🍎 is one. The same rule applies to todos and
projects. Existing todos aren't checked or changed: `GET
/todos/title-problems` lists those that break the rules (with the rule),
and the UI shows them under "Titles to fix" until they are renamed. There
is no database constraint on todo titles for that reason (a `CHECK … NOT
VALID` would still refuse to mark such a todo done).

## Competing edits

- Todos get `version` (starts at 1, +1 on every change). `PATCH` must carry
  the version the client saw, a whole number from 1 to 2147483647 (the
  column is a 32-bit `INTEGER`): `Min<1> & Max<2147483647>` on the field,
  plus a whole-number check in the handler (Encore has no integer type), so
  `1.5`, `1e30` or `2^31` get `400 invalid_argument` instead of a `500` from
  Postgres. The contract says `integer`, `minimum`, `maximum`. Project ids
  in bodies that can't name a project get `400 failed_precondition`; ids in
  paths get `404`; the update is `… WHERE id = $id AND version
  = $version`. No row → the todo is gone (`404`), or it changed
  (`409 aborted`, `details.current` = the todo now).
- The UI's rename shows "Changed meanwhile to: <their title>" next to my
  text, keeps my text, and offers "Save mine anyway" (sends their version)
  or Cancel. A done, priority or project change that conflicts takes the
  current todo and says my change wasn't saved.
- Saving a todo that was deleted: `404`; the UI says "This todo no longer
  exists.", keeps my text, and never re-adds it.

## Failed saves and lost replies

- Every save the UI makes carries an idempotency key, generated once per
  intended change and reused by Retry. A key belongs to one value: for a
  rename, Save, Enter and Retry all save what the field holds now; if that
  is the title of an earlier save whose reply never came, its key and
  version are reused (a retry), otherwise it gets a new key. (Reusing the
  old key for a new title made the server return the old stored title while
  the UI said "Saved.")
- Adding: an add that got no reply at all may have been saved. It leaves
  the add box and waits as an **Unsaved todo** card under it: its title and
  priority (editable), what went wrong, and its own **Retry**. Retry (or
  Enter in the card) resends the add's own key, so the server returns the
  todo if it was made or makes it now, then changes the todo to what the
  card holds if I corrected it. A correction that fails, or breaks a title
  rule, keeps the card with my text, the reason (the rule's own message) and
  Retry; the todo already made shows in the list as the server has it. The
  add box is free meanwhile, and whatever I add there is a new todo. An
  answer that says nothing was saved (a title rule, 503) keeps the text in
  the box as before.
- The card's correction is a change like a rename: it is sent against the
  version my add created (1), with its own key. So a correction that
  landed but whose reply was lost is recognised as mine when resent, and a
  change someone else made after the add is a conflict: their title shows in
  the card with **Save mine anyway**. A card I didn't correct only resends
  the add, leaving any later change on the server as it is.
- Deleting a todo keeps its add key (`deleted_todo_keys`, migration 6), so
  resending that add later is `404` "That todo was deleted." instead of a new
  todo. The card then keeps my text, says someone deleted it, and offers
  **Add it again**, a deliberate new add with a new key. (Keys of todos
  deleted before migration 6 aren't known.)
- If a new title then meets a conflict whose current todo is one of my own
  unanswered saves (my email, that title, that save's version + 1), my
  earlier save landed: it isn't a competing edit, so the new title is saved
  on top of it with a new key. "Saved." shows only when the todo the server
  returns has the title I sent.
- Create: `todos.create_key` (and `projects.create_key`) is unique; a
  repeated key returns the todo it made instead of adding another.
- Change: the row keeps the key of its last change (`change_key`). A
  `PATCH` whose version no longer matches but whose key equals `change_key`
  is a retry of a change that was applied: it returns the todo instead of a
  conflict.
- Delete: a retry that finds the todo gone is treated by the UI as done.
- When a save fails (no connection, `5xx`, `503`), the UI says it wasn't
  saved, keeps what I typed, and shows Retry next to it.

## An unavailable database

Probe (2026-09-29): with the database container stopped, every request
**hung for 30 seconds**, then failed with `500`, and that `500` came from
the auth handler — which runs outside service middleware — with Encore's
`internal_message` "timeout establishing connection". After the container
restarted (on a new port), `encore run` recovered by itself.

So `todo/health.ts` runs `SELECT 1` raced against 2 seconds, sharing one
probe between concurrent requests and trusting a result for one second.
The auth handler and the middleware check it first and answer `503
unavailable` "The database is unavailable, so nothing was saved. Try again
shortly." without starting any work; an unexpected error re-probes, so a
failure mid-request reports the outage too. The auth handler also turns any
other non-`APIError` into a generic one, closing the leak above.
`GET /ready` probes afresh and also compares `schema_migrations` with
`SCHEMA_VERSION` (a constant; a server test fails if it differs from the
newest migration file). The middleware skips its pre-check for `/ready`, so
readiness gives its own reason.

Found while building: a signed-in request in the probe's trusted second
still waits in Encore's pool for 30 seconds; its auth handler now re-probes
on failure, so it too ends in `503`, not `500`. A readiness probe sends no
cookie, so it never runs the auth handler; the browser tests ask `/ready`
the same way.

## Contract

`scripts/contract.ts` now describes errors by code rather than by status,
since `400` can be `invalid_argument` or `failed_precondition`, and adds
`409 aborted` (with `details.current`) and `503 unavailable`.

## Tests

- Projects and title rules: server tests and browser tests.
- Competing edits: browser tests with two signed-in people (two contexts).
- The server can't be reached: the browser aborts the `PATCH`; Retry after
  the route is restored saves once.
- The reply is lost: the browser lets the `POST` reach the server and then
  drops the reply; Retry leaves exactly one todo.
- The database goes away and returns, Database down: browser tests stop
  the e2e namespace's Postgres container (`docker stop`), check `/ready` and
  the UI's refusal, start it again, and save.

## Trade-offs

- The health probe adds one `SELECT 1` per second at most, and during the
  first second of an outage a request can still wait for Encore's 30-second
  connection timeout.
- `version` is now required on `PATCH`: API clients from change 03 must
  send it. Silently overwriting would break the requirement.
- Keys are stored on the rows, so a retry of an add whose todo was since
  deleted adds it again. A separate key table would remember it; the spec's
  scenario doesn't need that.

## Built beyond the spec

| What | Belongs to |
| --- | --- |
| A todo added while a project is selected goes into that project | polish |
| Idempotency keys on project creation and on changes (not just adding todos) | polish (the requirement covers any save) |
| Conflicting done/priority/project changes take the current todo and say so | polish |
| Deleting a todo that is already gone counts as done in the UI | polish |
| `GET /ready` also reports the schema version | polish |
| A todo's controls wait while its own save is on its way | polish |
| "Titles to fix" has a "Fix title" button that opens the rename | polish |
| Projects can be renamed and deleted in the UI ("Rename project", "Delete project") | polish (the spec asks for it; no scenario) |
| A version outside 1 to 2147483647, or not whole, is `400` (verifier finding) | polish |
| After a lost rename reply, a new title is saved as a new request, on top of my own landed save (verifier finding) | polish |
