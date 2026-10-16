# Design

## Context

Change 02 left a JSON API whose requests are checked by VineJS validators
and whose responses are whatever the transformers produce. This change adds
a priority to every todo (the first change to existing rows), publishes the
API as an OpenAPI 3.1 document, and checks every response against it.

## Framework facilities used

| Need                                     | Facility                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Priority column, existing rows normal    | A Lucid migration: `priority text not null default 'normal'` with a check constraint                      |
| Migration step separate from start       | `node ace migration:run` (Lucid); each migration runs in its own transaction, so a failed run leaves nothing half-done |
| Request checks                           | VineJS validators (`request.validateUsing`), as before, plus `priority` as a VineJS `enum`               |
| The contract's schemas                   | VineJS schemas, turned into JSON Schema by VineJS's own `toJSONSchema()`                                  |
| Response checks                          | The same VineJS schemas, run on each outgoing body                                                         |
| Browser types                            | Tuyau (request types from the validators, response types from the controllers' return types), whose response type is now the contract's type |

## Decisions

**Priority.** `low`, `normal` or `high`; a todo added without one is
`normal`. Stored as `text` with a check constraint (rather than a Postgres
enum type, which is awkward to change later) and a database default of
`normal`, so the migration's `ADD COLUMN … DEFAULT 'normal' NOT NULL` makes
every existing todo normal in one statement and touches nothing else (not
`updated_at`, not the creator). The API accepts `priority` on add and on
change. Priority doesn't affect the order or the filters.

In the list, each todo has a "Priority" select (Low, Normal, High) that
saves as soon as it changes; the new-todo form has a "New todo priority"
select that starts at Normal.

**One source for the contract: VineJS schemas.** `app/contract/` holds:

- `schemas.ts`: the response shapes (`User`, `Todo`, the list, and the three
  error shapes) as VineJS schemas;
- `operations.ts`: one entry per API operation (route name, method, path,
  summary, whether sign-in is needed, the request validator it uses, and the
  schema of each response status);
- `openapi.ts`: builds the OpenAPI 3.1 document from those, with
  `toJSONSchema()` for every body.

The request validators stay in `app/validators` and are referenced from the
operations, so the checks the controllers run and the document are the same
objects.

**Where the document is.** `GET /api/openapi.json`, without signing in. It
describes signing up, signing in and out, and the four todo operations; the
session cookie and CSRF header as security schemes, with how to get them; and
for every operation its 2xx body and its errors (`400`, `401`, `403`, `404`,
`422`, `500`), each with its own schema, so a client can tell a bad request
from a missing todo from a server error.

**Requests.** Checked by the VineJS validators as before (query, body, and
the route's number matcher for `:id`). A bad request is `422` (or `400` for
malformed JSON, `404` for an id that can't exist), and nothing is saved.
Unknown fields are ignored, not rejected: VineJS drops them and has no
"reject unknown" mode. The published request schemas say so
(`additionalProperties: true`), so the document and the behaviour agree.

**Responses.** An `enforceContract` middleware on the `/api` routes checks
each success body against the operation's schema for that status. The check
runs the VineJS schema on the body as JSON (after `JSON.stringify`), and the
result must equal the body exactly: VineJS would silently drop an extra
field, so "equal after validation" is what catches, say, a leaked password
hash. The API's error bodies (built by the exception handler) are checked
the same way against the error schemas. A body that fails becomes
`500 { errors: [{ message: "Internal server error" }] }`, and the details go
to the log.

**Browser types follow the contract.** `TodoTransformer` and
`UserTransformer` are typed to return the contract's `Todo` and `User`
(`Infer<typeof todoSchema>`), so the generated page-prop types and Tuyau's
response types are the contract's. Renaming a contract field breaks the
server's type check (the transformer) and the browser's (the page). This was
checked once by renaming `title` in the schema and running `npm run
typecheck` (see progress.md).

**Upgrades.** Schema changes run only through `node ace migration:run`
(`--force` in production); starting the app never migrates. Lucid records
each migration, so a second run does nothing. Each migration runs in one
transaction: a run that fails (for example because a column is in the way)
leaves the schema and data exactly as before and is not recorded, and runs
again once the cause is fixed. Tests prove this on a throwaway database
filled as the previous version stored it: upgrade, upgrade again, and a
failed-then-retried upgrade.

## Hand-rolled, and why

- **The OpenAPI document and the response check** (`app/contract/`,
  `enforce_contract_middleware`). AdonisJS 7 has no OpenAPI generator or
  response validation. The official `@tuyau/openapi` targets Tuyau 0.x (it
  reads the old generated `api.ts` through ts-morph) and doesn't work with
  the Tuyau 1.x this kit ships. The hand-rolled part is small: a list of
  operations and a loop that calls VineJS's own `toJSONSchema()` and
  `validate()`.

## Risks / Trade-offs

- **Two places name each operation**: the routes file and
  `operations.ts`. A test checks that every `/api` route has an operation
  and vice versa, so they can't drift apart silently.
- **Checking every response costs a validation per request.** Negligible at
  this size.
- **Unknown request fields are ignored.** A misspelled field on `PATCH`
  changes nothing and still answers `200`. Rejecting unknown fields would
  need a custom VineJS rule; left for later.

## Built beyond the spec

| Behaviour                                                                     | Where                          | Belongs to |
| ----------------------------------------------------------------------------- | ------------------------------ | ---------- |
| Priority can be chosen when adding ("New todo priority")                      | page, `createTodoValidator`    | polish     |
| A test that every `/api` route is in the contract and vice versa              | `tests/functional/contract.spec.ts` | polish |
| Error bodies (not only success bodies) are checked against the contract       | exception handler              | polish     |
| JSON that isn't an object or array answers `400` "The request body isn't valid JSON" (was the body parser's `422`) | exception handler | polish |
| A test that an extra response field (a password hash) becomes a `500`         | `tests/functional/contract.spec.ts` | polish |
| Priority shown by weight (High bold, Low muted) as well as by the select's text | `app.css`                       | 05         |
| A field sent as `null` (`priority`, `done`) is refused with `422`, not ignored | `app/validators/todo.ts` | polish |
| A JSON array as a request body is refused with `400` before anything runs      | `enforce_contract_middleware` | polish |
