# Design

Agreed with the owner on 2026-09-29. Background on the kits and what we
reuse later: [docs/kit-evaluation.md](../../../docs/kit-evaluation.md).

## Context

The first version of a shared todo list, and the base for a CRUD framework
that later changes grow toward an ERP. Built with AdonisJS 7 on the server
and React + Vite in the browser, on PostgreSQL 17.

## Starter kit

The official AdonisJS **React kit** (`create-adonisjs --kit=react`, Inertia).
It is the framework's own React + Vite path: one process on port 8101, with
Vite running inside the Adonis server in development, so no second dev
server is needed.

Rejected: the `api-monorepo` kit (empty frontend folder; the React/Vite app
and a second port would be hand-rolled) and the community kits (see
kit-evaluation.md; ideas from them are picked individually).

## Framework facilities used

| Need                                               | Facility                                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP routing, controllers, env validation, logging | `@adonisjs/core`                                                                                                                             |
| Database access, migrations, schema generation     | Lucid (`@adonisjs/lucid`) on `pg`                                                                                                            |
| Input validation                                   | VineJS, via `request.validateUsing`                                                                                                          |
| JSON shape of a todo                               | Transformer (`BaseTransformer`) with the kit's `{ data: … }` serializer                                                                      |
| React pages with server-typed props                | Inertia (`@adonisjs/inertia`, `@inertiajs/react`)                                                                                            |
| Asset bundling and dev reload                      | `@adonisjs/vite` (Vite 8)                                                                                                                    |
| Typed calls from React to the JSON API             | Tuyau (`@tuyau/core`), generated from the routes                                                                                             |
| CSRF and security headers                          | `@adonisjs/shield`, left as the kit ships it (CSRF on)                                                                                       |
| Styling and components                             | The kit's own CSS, layouts and lucide icons (Tailwind + shadcn deferred)                                                                     |
| Tests                                              | Japa: `@japa/api-client` for HTTP, `@japa/browser-client` (Playwright) for the UI, Lucid test utils for migrations and per-test transactions |

## Decisions

**Postgres only.** The kit defaults to SQLite. We configure Lucid for `pg`
from `DATABASE_URL` and remove `better-sqlite3`, so dev, test and production
use the same database engine. Migrations run only with
`node ace migration:run`; starting the server never migrates, resets or
seeds.

**Schema.** One table: `todos(id, title, done, created_at, updated_at)`.
`title` is `text`, `done` is `boolean not null default false`, timestamps
are `timestamptz`.

**Order.** Newest first: `created_at desc, id desc`. We don't use
`updated_at`, because the spec says renaming or completing doesn't move a
todo. `id` is only a tie-break, so a later switch to UUID keys doesn't
change the order.

**One write path: a JSON API.** Inertia renders the Todos page. Every change
goes through a small JSON API that the page calls with Tuyau and that curl
can call too:

| Operation         | Request                                    | Success                                                       | Errors             |
| ----------------- | ------------------------------------------ | ------------------------------------------------------------- | ------------------ |
| List              | `GET /api/todos?filter=all\|open\|done`    | 200 `{ data: Todo[], meta: { counts: { all, open, done } } }` | 422 unknown filter |
| Add               | `POST /api/todos` `{ title }`              | 201 `{ data: Todo }`                                          | 422 blank title    |
| Rename / complete | `PATCH /api/todos/:id` `{ title?, done? }` | 200 `{ data: Todo }`                                          | 404, 422           |
| Delete            | `DELETE /api/todos/:id`                    | 204                                                           | 404                |

`Todo` is `{ id, title, done, createdAt, updatedAt }`. This is the base that
change 03 turns into a published, runtime-checked contract.

**Filtering on the server.** The filter is in the page URL (`/?filter=open`),
so reload and shared links keep it. The server returns the filtered todos
and all three counts from one query (`count(*) filter (where …)`). After a
change succeeds, the page asks Inertia to reload only the `todos` and
`counts` props, so a todo leaves the Done view and the counts update as soon
as the save returns. An unknown filter in the page URL shows All. The API
rejects an unknown filter with a 422.

**Loading and failure are never shown as empty** (scenario "Loading or
failed, not empty"). There are three ways the list reaches the screen:

1. **Opening the page.** Inertia sends the list inside the page itself, so
   the first render already has it: there is no loading moment. If the
   server can't load the list, it answers the error page ("Something
   broke."), never an empty Todos page. Test: "a first load that fails shows
   an error, never 'No todos yet'" (forces a real database failure).
2. **Choosing a filter**, and
3. **Refreshing after a change** (the partial reload of `todos` and
   `counts`). Both are Inertia visits. While one is in flight the page shows
   "Loading…" (`role="status"`) and hides the empty message; the list stays
   as it was until the new one arrives. If the server can't be reached it
   says "Couldn't load the list. Check your connection and try again."
   (`role="alert"`), again without an empty message; a server error swaps in
   the error page. A small hook (`useListState`) follows Inertia's own
   router events (`start`, `success`, `networkError`, `httpException`,
   `finish`) to do this. Tests: "while the list loads it says so" (delays the
   request) and "a list that can't be loaded says so" (aborts it).

"No todos yet" and "No open/done todos." therefore appear only when the list
the server sent really is empty. The cost: "Loading…" shows briefly after
every change, while the list refreshes.

**Titles.** VineJS trims the title (JavaScript's `trim`, so tabs, line
breaks and other Unicode whitespace too) and rejects one with nothing left (422),
on add and rename. A title containing a NUL character (`\u0000`) is also
rejected with a 422 ("Title contains a character that can't be saved"):
PostgreSQL text can't store it, and letting it through made the insert fail
inside the database as a 500. Full title rules come in change 04.

**Blank title in the rename editor.** Save is unavailable (disabled), and
Enter does nothing, while the title is empty or holds only whitespace, as the
spec asks. The saved title doesn't change. Cancel closes the editor and shows
the saved title. A title the server still rejects (for example one containing
a NUL character) keeps the editor open with the typed text and the server's
message under the field.

**Add is unavailable while blank.** The Add button is disabled while the
new-todo field is empty or holds only spaces, and Enter does nothing then.
The API still rejects a blank title with a 422 for other clients.

**Double-click to rename.** Double-clicking a todo's title opens the same
editor as its Rename button, as in TodoMVC. We chose double-click over a
single click so that single clicks and drag-selecting the title stay free
for copying (a double-click still selects the word under the pointer). The
title stays plain text rather than becoming a second button: the Rename
button is the keyboard and screen-reader way to do the same, and its tooltip
mentions the shortcut. The title shows a text cursor on hover. Unlike
TodoMVC, a blank title keeps the old one (see above) and clicking away doesn't
save.

**Error responses never show internals** (ENGINEERING.md), in every mode,
development included. `app/exceptions/handler.ts` turns the kit's debug
rendering off (`debug = false`) and always uses the status pages:

- server errors (5xx) answer `{ errors: [{ message: "Internal server error" }] }`
  to API and JSON requests, and the kit's server-error page to page requests;
- API client errors (4xx) answer `{ errors: [{ message, code }] }`, validation
  errors keep VineJS's `{ errors: [{ message, rule, field }] }`.

The trade-off: no stack-trace page in development. The full error is still
logged to the terminal by `report`.

**Accessible names** follow HARNESS.md: textbox "New todo title", button
"Add"; one list item per todo; checkbox "Done", buttons "Rename" and
"Delete"; while renaming, textbox "Todo title" and buttons "Save" and
"Cancel"; filter links "All", "Open", "Done" with their counts in the name
(e.g. "Open 3"), the current one marked `aria-current="page"`.

**Sign-in scaffolding stays in place but unused.** Change 02 adds users, so
the kit's auth provider, config, `User` model, users migration, sign-up and
sign-in controllers, validators and pages stay in the repo.

Their routes stay registered but answer 404, through a one-line
`accountsDisabled` middleware that throws the router's own "route not found"
error. Unregistering them was tried first. It doesn't work in v7: the kit's
controllers and pages refer to those routes by name, Tuyau type-checks the
names against the registered routes, and type checking and the build fail.
Change 02 turns accounts on by removing that middleware. The route names
remain in the typed client, and change 03 must keep them out of the OpenAPI
document while they are disabled.

The users migration stays because the generated `database/schema.ts` gives
the `User` model its columns, so change 01 creates an empty `users` table
that nothing uses.

**CSRF stays on**, as the kit ships it. Tuyau sends the `X-XSRF-TOKEN` header
automatically. Curl users first `GET /` to receive the `XSRF-TOKEN` cookie
(the README shows how). This protects the sessions change 02 introduces.

**UI.** The kit's defaults stay: its hand-written CSS, layouts, icons and
pages (home, dashboard, settings and auth pages remain in the repo; the
Todos page takes over `/`). Tailwind 4 with shadcn (Base UI) and the COSS
registry remains an option for later, as described in kit-evaluation.md;
nothing in this change stops it being added.

## Hand-rolled, and why

- **Test database lifecycle.** HARNESS.md asks for a new `todo_adonis_t_*`
  database per test run, dropped afterwards. Lucid can migrate, truncate and
  wrap tests in transactions but can't create or drop a database. A small
  step in the test entry point creates the database before the app boots,
  and a teardown hook drops it. Inside a run we use Lucid's own tools:
  `migrate()` once, then a global transaction per test.
- **Restart test.** Proving todos survive a restart needs the real server
  started, stopped and started again as a separate process. Japa has no
  helper for that. That test commits real data and truncates afterwards,
  because a separate process can't see a rolled-back transaction.

## Risks / Trade-offs

- **Two round trips per change** (save, then reload the list). Simple and
  always consistent with the server. The cost is a short wait before the
  list updates; the instant-update variant was rejected because it would
  duplicate the filtering logic in the browser.
- **An unused `users` table** exists from change 01 onwards.
- **CSRF makes curl slightly clumsier** (fetch the token first).
- **Browser tests need Chromium** installed once by Playwright (~150 MB).

## Built beyond the spec

Behaviour that exists in change 01 but isn't asked for by its spec. It stays
(nothing working is removed); each item names the later change whose spec
will cover it, or "polish" when none will. Tests for these keep their
descriptive names rather than a change 01 scenario name.

| Behaviour | Where | Belongs to |
|---|---|---|
| API rejects a missing `title` with a 422 (the spec covers only spaces) | validator; API test "saves nothing when the title is missing" | 03 (typed, validated contracts) |
| API rejects a non-boolean `done` with a 422 | validator; API test "rejects a done value that is not true or false" | 03 |
| API rejects an unknown filter with a 422 (the page falls back to All) | validator; API test "rejects an unknown filter" | 03 |
| API answers malformed JSON with a 400 "The request body isn't valid JSON" and saves nothing | body parser + exception handler; API test | 03 ("invalid priority or malformed JSON") |
| API answers 404 for a todo that doesn't exist (rename, delete) | `findOrFail` + handler; two API tests | 03 (missing-record errors) |
| API client errors share one JSON shape `{ errors: [{ message, code }] }` | exception handler | 03 |
| CSRF protection on the API (token required for changes) | Shield, as the kit ships it; API test "rejects a request without a CSRF token" | 02 (sessions) |
| Filter kept in the page URL (`/?filter=open`), so reload and links keep it. The proposal excludes this; opening the app (`/`) always shows All | page controller, filter links | polish |
| Theme toggle (light/dark) | the kit's header | polish |
| The Done checkbox shows the new state while saving, and reverts on failure | `TodoItem` | 05 (pending state is distinguishable) |
| Controls are disabled while their change is saving (no double submit) | `NewTodoForm`, `TodoItem`, `RenameForm` | 04 (repeated activation creates no duplicates) |
| "Couldn't reach the server. Try again." on network failure | `describe` in the page | 04 (known failures offer retry) |
| Field errors tied to their input (`aria-invalid`, `aria-describedby`) | new-todo field, rename editor | 05 (invalid fields expose their explanation) |
| Errors clear as soon as you type | new-todo field, rename editor | 05 (stale feedback clears) |
| Opening a rename focuses its title field | `RenameForm` (`autoFocus`) | 05 (opening rename focuses its input) |
| Done shown by strike-through as well as the checkbox | `app.css` | 05 (non-colour meaning) |
| Narrow-screen layout (rows wrap under 520px) | `app.css` | 05 (320–1440px layouts) |
| Text cursor on a title, and the Rename tooltip mentioning double-click | page, `app.css` | polish |
| A title the server rejects keeps the rename editor open with the typed text and the message | `RenameForm` | 04 (rejection preserves draft input) |
| Error messages inline under the field (add, rename) and at page level (done, delete) | page | 05 (explain the current state) |
| `aria-current="page"` on the active filter | filter links | 05 (accessible states) |
| An id beyond the database's integer range answers 404, like any missing todo | `Todo.findByIdOrFail`; API test "answers 404 for an id beyond the database integer range" | 03 (missing-record errors) |
| Browser tab title "Todos - AdonisJS" | `Page` title + the kit's app name | polish |
| Theme choice remembered in a cookie (`app_theme`) | the kit's theme toggle | polish |
| The app stops within seconds on SIGTERM, frees its port and starts on it again | test "stops within seconds, frees its port and starts on it again" | review item (ENGINEERING.md reviews how the app runs) |
| The app takes its database from `DATABASE_URL` in the environment | test "uses the database given in DATABASE_URL" | review item |
| Every control has its plain accessible name, checked in one test | test "every control has its plain accessible name" | ENGINEERING.md, UI (a review item) |

Not yet built: titles have no length limit in change 01. Change 04 adds the
1–200 code point rule and the other title rules.
