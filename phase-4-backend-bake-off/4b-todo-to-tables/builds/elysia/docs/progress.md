# Progress

## Before change 02 — real data (2026-09-29)

The real database (`db.env`) was empty and unmigrated. Migrated it with change
01's migration, started the production build against it and, through the UI,
added six todos, marked two done, renamed one ("Buy groceries" → "Buy
groceries for the week") and deleted one ("Water the plants"). One title is 224
characters long, pasted as a real note might be; change 04's title rule must
list it, not change it. Five todos remain (ids 1, 3, 4, 5, 6). Each change
compares them against this baseline.

## Change 02 — users (commit b8e9e5f)

**Built.** Sign up, sign in and sign out; every todo route needs a session
(401 `{"error": "Sign in first"}` otherwise); each todo shows "Created by" and
"Last changed by" (emails). Migration 0001 adds `users`, `sessions` and two
nullable columns on `todos`; the real database's five todos are byte-for-byte
unchanged after it and show no creator.

**Decisions.**
- Elysia has no authentication or session store. Its docs recommend Better
  Auth, mounted as a separate handler. I used Elysia's own cookie and macro
  facilities with `Bun.password` and a small sessions table instead, so the
  auth routes stay inside Elysia's schemas, Eden types and (change 03) the
  OpenAPI contract. Rationale is in the change's design.md.
- The cookie holds a random token; the database stores only its SHA-256.
- Browser tests now pick free ports (change 01 used fixed 8113/8114, which
  ENGINEERING.md forbids).
- The spec commit f7d4f6c had replaced the README's application section
  (setup, commands, API) with the shared overview; I restored it, updated for
  accounts. Its "Validate the documents" block said `npm ci`, but there is no
  npm lockfile, so it now says `bun install --frozen-lockfile`.

**Spec gaps logged:** password rules, how a person is shown, whether adding
counts as a change, sign-out has no scenario, how long a sign-in lasts.

**Surprises.**
- An Elysia macro can declare a `cookie` schema, but inside its `resolve` the
  cookie's value is still typed `unknown`; I narrowed it by hand.
- A plugin used twice (`auth(db)` in two places) would register its routes
  twice, so the guard (macro only) and the auth routes are separate plugins.
- Eden reads the response body before handing you `response`, so cloning it
  afterwards gives an empty body. The first version of *Look for my password*
  passed even when I broke it on purpose. The checklist's "break it" step
  caught this; the test now checks what Eden parsed.

## Change 03 — priority and API contracts (commit 110cc2b)

**Built.** Priority (low / normal / high) on todos, set when adding or from
each row; existing todos become normal. The API is published as OpenAPI
3.1.2 at `/api/openapi/json` (browsable at `/api/openapi`), generated from the
same route schemas that check every request and response and that type the
browser through Eden. A response breaking its schema becomes a 500.
Migrations are repeatable, retryable (one transaction) and safe to run twice
at once (advisory lock). The real database's todos are unchanged apart from
priority `normal`; a second migration run changed nothing.

**Decisions.**
- One contract source: the Elysia `t` schemas. No separate OpenAPI file to
  keep in sync. Renaming a response field on the server fails the browser's
  `tsc` (checked while breaking things on purpose).
- Shared shapes are Elysia `.model()`s, so the document names them.
- JSON-only bodies with Elysia's own `parse: 'json'`, per route: a
  group-wide guard also rejected DELETE and sign-out, which have no body.

**Spec gaps logged:** where the document lives; the "bad response" scenario
needs an injected fault; choosing a priority when adding; priority doesn't
reorder; simultaneous migration runs.

**Surprises.**
- Elysia maps a response that fails its schema to **422**, as if the client
  were at fault; it had to be mapped to 500 by checking
  `error.type === 'response'`.
- `t.UnionEnum` puts its *first* value in the schema as `default`, so the
  document claimed priority defaults to low. An explicit `default: 'normal'`
  fixes it.
- Without `parse`, Elysia also accepts form-encoded and multipart bodies and
  documents all three content types.
- Drizzle's migrator reads the last applied migration *outside* its
  transaction, so concurrent runs can apply the same migration twice. The
  test failed without the lock.

## Change 04 — projects and reliable editing (commit ae67daf)

**Built.** Projects (create, rename, delete, refused while busy), moving
todos, viewing by project with filters and counts. Title rules for todos and
projects (1–200 user-perceived characters, no line breaks); the real
database's 224-character note is listed under "Titles to fix", unchanged.
Renames are version-checked (409 with the current todo, "Save mine anyway",
404 when deleted). Adds carry a request id, so a retry after a lost reply
can't duplicate. Retry keeps the text after a failed save. A database outage
answers 503 and the app recovers by itself; `/api/health/ready` reports
reachable-and-migrated. The real database's five todos are unchanged (no
project, version 1) and it reports ready.

**Decisions.**
- The title rule is a TypeBox format registered through Elysia's own
  `elysia/type-system`, so it is part of each route's schema. The rule
  itself (grapheme counting with `Intl.Segmenter`) is shared with the
  browser.
- Only renames are version-checked; done / priority / project clicks are
  last-write-wins, so a quick double click can't conflict with itself. A
  repeat of a change already applied answers 200, which makes a retried
  rename after a lost reply succeed.
- Outages are tested through a TCP proxy in front of PostgreSQL, not by
  stopping the shared server, which also holds the real database.

**Found and fixed from change 03.** Elysia fills schema defaults into
request bodies. The priority schema had `default: 'normal'` (and
`t.UnionEnum` adds its first value as a default when you give none), so
every PATCH without a priority, such as ticking Done, reset it to normal.
Change 03's tests set priority last, so they never saw it. Now
`default: undefined`, with a regression test.

**Spec gaps logged:** what counts as a character; which line breaks; how
bad titles are listed; which edits compete; project name uniqueness and
competing project renames; where a new todo goes in a project view;
readiness address; deleting a changed todo.

**Surprises.**
- Eden doesn't throw when the connection fails: it returns status **503**
  with no `response`, the same status the server uses for "database
  unavailable". The browser tells them apart by the missing response.
- Bun's Postgres client fails fast (`ERR_POSTGRES_CONNECTION_CLOSED`) while
  the database is gone and reconnects by itself afterwards, so no pool
  handling was needed.
- Spreading a shared `{ 400: 'Error', … } as const` into route `response`
  maps turned the status keys into strings for Elysia's types; they are
  written out per route instead.
- Test cleanup: `DROP DATABASE … WITH (FORCE)` intermittently failed with
  "permission denied to terminate process", presumably a background
  connection owned by another role. This left three test databases and
  showed up as a nameless bun test failure. Drops now retry briefly.

## Change 05 — everyday usability (commit 1da299a)

**Built.** Keyboard-only use with focus placed after every action (the
Rename button after a rename, the next todo after a delete, the new-todo
field after an add) and a visible outline. A status line that only ever
shows the latest outcome. Errors next to and tied to their field, each
announced from one live region. Rows that wrap from 320 to 1440 pixels, and
at 200% zoom (tested as the halved width), with long titles and project
names. An axe-core scan with no violations. Screenshots in
`docs/screenshots/`. Browser only; the real data is unchanged.

**Decisions.**
- No UI library: native controls, ARIA attributes, CSS, and one small
  focus hook for controls that disappear.
- Row controls keep their fixed names (ENGINEERING.md) and are *described*
  by the todo's title, so a screen reader says which todo a Rename is for.
- Retry shows only for failures that might succeed if sent again; a title
  the server rejects needs editing instead.
- Screenshots come from a separate command, so `bun run test` never
  rewrites committed files.

**Spec gaps logged:** where "Saved / Saving" come from, errors without a
field, focus after delete, 200% zoom as half width, what "announced once"
means.

**Surprises.**
- The layout test caught a 2,000-pixel sideways scroll that no screenshot
  showed. After deleting a todo with a 200-character title, the status line
  "Deleted “WWW…”" was one unbreakable word.
- `AxeBuilder` refuses pages made with `browser.newPage()`; it needs a
  page from `browser.newContext()`.
- An always-present but empty status line broke change 01's "loading
  disappears" check, which asked for *no* status region. Hiding the empty line
  would also hide it from screen readers, so the check now looks for the
  loading text instead.
- Nothing framework-specific was hard here: Elysia and Eden aren't involved
  in browser behaviour.

## Verifier findings on changes 03–04 fixed (2026-09-29, commits f438336, 9572873)

An independent verifier accepted changes 02 and 05 and found five problems.
Change 06 not started.

**Fixed.**
1. *The OpenAPI document wasn't valid 3.1.* `@elysiajs/openapi` 1.4.16
   emits fragment `$id`s from `.model()` (on nested copies too), a bare
   `$ref: "Todo"` inside arrays, 3.0's `nullable`, and
   `content: {type: "void"}` on 204s; in production it also listed the UI's
   `""` and `/*` routes. The plugin option `exclude.paths` drops the UI
   routes. For the rest it has no option, so `src/server/api-docs.ts`
   returns a repaired copy from a local `onAfterHandle`; the plugin isn't
   patched. Test: *the served document is valid OpenAPI 3.1*, served with a
   UI mounted, checked by Hyperjump (official 3.1 `schema-base`) and
   `@readme/openapi-parser` (resolves every `$ref`).
2. *The bad response test was hollow.* The blanked title crashed
   `titleProblem()` before any response existed. The list now leaves a
   non-text title for the contract, and the test asserts the contract's own
   log line. It fails with the list's `200` schema removed, and with the old
   crash restored.
3. *Ids weren't bounded integers.* All ids are
   `t.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })`, versions
   1..2147483647: `2.6`, `1e30` and `9223372036854775808` get 422 (they gave
   500, or a different project). A whole number naming no project is still
   422 "That project doesn't exist". Tests in both suites cover path and body
   ids and versions.
4. *Typing during an add was erased.* The reply clears the title and
   priority only if they still hold what was sent. Browser test.
5. *An outage on page load showed the sign-in form.* Only 401 means signed
   out; otherwise the page says the database is unavailable, with Try again.
   Browser test through the TCP proxy. Auth routes now document 503.

**How verified.** Each fix broken on purpose in a scratch clone (8 breaks:
repair removed, exclusion removed, list contract removed, crash restored,
ids and versions back to `t.Number`, field always cleared, 503 treated as
signed out); each failed its test. CHECKLIST from a fresh clone: install,
Playwright, migrate, build, check, test (53 API + 68 browser) passed with a
clean `git status`; dev server + Vite loaded, signed up and added a todo;
production start on a throwaway database with the README's curl calls,
malformed JSON 400, unknown routes 404, bad ids 422, no internals; the real
database migrated (nothing pending) and its five todos byte-identical.

**Surprises.**
- Writing the full pointer in `t.Ref('#/components/schemas/Todo')` fixes the
  document and still validates, but Eden then types the list as `unknown[]`.
- Inside `t.Nullable`, Elysia reports the outer schema's `error`, so the
  project id's message had to go on both.
- Elysia's path coercion is `Number()`-like: `/api/todos/1e3` is todo 1000.
  Harmless (a whole number either way), logged.

**Spec gaps logged:** typing while an add saves; opening the app during an
outage; what an id is; how "valid OpenAPI 3.1" is judged.

**Next:** change 06.

## Change 06 — app layout and look (2026-09-29)

The framework work that was change 06 is now change 07 (paused on
`claude/elysia-06`). This change was built on `claude/elysia-layout` from
`impl/elysia`.

**Built.** The owner-approved prototype's shell with shadcn/ui on Tailwind
CSS v4:
- A top bar with the app name, your starred projects as tabs (in the order
  you starred them, ✕ to unstar), who is signed in and Sign out.
- A sidebar with My tasks, All tasks, Projects and each project, with open
  counts and stars. Each view has an address (`/`, `/my-tasks`, `/projects`,
  `/projects/:id`).
- A Projects page with open and done counts and New project.
- Filter chips above every list, and a priority badge (icon and word) that
  cycles Low → Normal → High. Open high-priority rows have a red bar.
- The ⋯ Task actions menu: Rename, Priority, Move to, Delete. Double-click
  still renames.
- Moving: drag a task onto the sidebar, or use Move to. Select several and
  use Move selected to (one atomic `POST /api/todos/move`).
- The phone sidebar behind Open menu (a shadcn Sheet).

Server: `project_stars` (migration 0004, per person, cascades), `starred`
and `tab` on each project, idempotent `PUT`/`DELETE /api/projects/:id/star`.

**Framework help vs hand-rolled.**
- shadcn/ui gave Button, Badge, Checkbox, DropdownMenu (sub-menus, radio
  items), Sheet, Input and NativeSelect, copied into
  `src/web/components/ui/`. Through Radix they bring menu roles, arrow keys,
  focus traps and focus return; lucide gives the icons; the Tailwind v4 Vite
  plugin gives the styles.
- Elysia gave the new routes with `t` schemas (bounded ids, 422s, the OpenAPI
  document, still valid 3.1), and Drizzle gave the stars table, the
  transaction and `onConflictDoNothing`.
- Hand-rolled: the shell composition, the badge cycle, `useView` (History
  API), three Elysia routes that serve `index.html` for the view addresses
  (`@elysiajs/static` has no page fallback), the drag targets (native HTML
  drag and drop), and the tab order (a SQL count).

**How verified.**
- Checklist from a fresh clone, in README order: 59 API and 86 browser tests
  pass, and `git status` is clean.
- Dev server plus Vite: signed up, created and starred a project, added
  inside it, reloaded its address, dragged a task, and opened the phone
  menu, all by accessible names.
- curl against the dev API: bad ids, malformed JSON and a gone id in a bulk
  move all get 4xx, with no internals; both OpenAPI 3.1 validators pass.
- Five behaviours broken on purpose in the clone, each failing its test:
  - stars not per person;
  - a bulk move that isn't atomic;
  - the badge cycling the wrong way;
  - a drop that does nothing;
  - adding in a project going to My tasks.
- The real database (`db.env`) migrated: its user, 5 todos, 2 projects and
  3 sessions are byte-for-byte unchanged, `project_stars` was added empty,
  and a second run changed nothing.
- Production start is deferred by the owner (ENGINEERING.md), so it wasn't
  run.

**Earlier tests changed, and why.** Only where change 06 moved or replaced
the control:
- *Task actions in one place.* Rename and Delete are chosen from the menu
  (`chooseAction`). The keyboard tests open the menu with Enter and wait for
  it to finish opening. Focus returns to Task actions, not the old Rename
  button.
- *Priority at a glance.* The row's Priority select became the badge: in
  `priority.spec`, the layout test, and "Move a todo".
- *View by project (modified) and Projects page.* "Show projects", "All
  projects" and "No project" became the sidebar's entries. Create project
  moved to the Projects page. After deleting a project the view is All
  tasks. The Project select became Move to.
- *Everyday usability.* The row-controls-on-screen check now lists Select,
  Done, the badge and Task actions.
- *The published contract.* The document's path list gained
  `/api/todos/move` and `/api/projects/{id}/star`.

**Surprises.**
- The shadcn CLI now writes a `cn` package import (shadcn's own
  replacement for clsx + tailwind-merge), not a local helper. It also needed
  a preset flag (`-p nova`) to run without prompts.
- Its default `--destructive` red and muted badge grey failed axe's 4.5:1
  contrast; both were darkened.
- Radix menus move focus a moment after each key. Tests that pressed keys
  back to back lost some, so the tests now check focus after every key.
- Timestamps at millisecond precision tied when two stars were made at
  once; the server now gives each tab its position.
- `@elysiajs/static` has no index fallback for client-side paths.
- TypeScript 7 rejects `baseUrl`; `paths` alone works.
- A throwaway database `todo_elysia_t_31bdb4d33c86` was still open by
  another process at the end, so it was left alone.

**Spec gaps logged:** the first view, whether a move counts as a change, the
keyboard route for dragging, priority in the menu, where projects are renamed
and deleted, empty-list wording, counts versus accessible names, tabs on a
phone, and star ties.

**Next:** change 07 (the declarative framework), rebuilt on this layout.

## Change 06 — feedback round: placement, calm rows, account and theme (2026-09-29)

The owner's feedback, the new "Account menu and theme" requirement, and the
verifier's findings on 242f718, in one round.

**Changed.**
- The sidebar runs the full height with the app name at its top. The top bar
  sits over the body only and holds the account button. The body starts with
  the starred tabs, then the title with its chips, then the add box and list,
  filling the width.
- One round Done check per row. Select appears on hover or focus, and stays
  on every row while anything is selected.
- One compact meta line per row, with who created and changed it left out on
  phones.
- The sidebar star sits before the count. Rename and Delete project are in a
  ⋯ Project actions menu.
- An account button (initials) opens a menu with the email, Light / Dark and
  Sign out. The theme is kept in a cookie and rendered into `index.html` by
  Elysia, so it loads without a flash. A head script covers the dev server.
- Verifier findings:
  - Focus no longer drops to the page after Move to, Move selected to or
    closing a tab.
  - Done badges are grey instead of faded (they failed 4.5:1), and axe now
    scans done tasks.
- Quick hover and fade transitions, all off under reduced motion.

**Framework help vs hand-rolled.**
- shadcn/Radix gave the account and project menus with radio items, focus
  return, and the `.dark` theme variables; Tailwind gave the `dark:` and
  `motion` variants.
- Elysia gave the page route that reads the cookie.
- Hand-rolled: the `index.html` rewrite, initials, where focus goes when a
  control removes itself, the reduced-motion rule.

**Tests changed, and why.**
- *The app shell:* placement checks, and who is signed in is read from the
  account menu. Sign out goes through it too (`users.spec`, `app-layout`).
- *Project actions:* `projects.spec`.
- New:
  - *Select several*, and the Select box showing when reached by keyboard;
  - *Switch to dark*, and initials;
  - focus after a move out of the view, after Move selected to, and after
    closing tabs, each checked again once the page settles.
- The axe scan includes done tasks of every priority.

**How verified.**
- A fresh clone passes in README order: 59 API and 91 browser tests, with a
  clean `git status`.
- The dev server and Vite work, including dark before the document finished
  loading.
- Page routes: themed from the cookie; any value other than `dark` is
  ignored; unknown paths are still 404.
- Five breaks on purpose, each caught by its test:
  - the server ignoring the theme cookie;
  - Select always shown;
  - no focus after a move;
  - no focus after closing a tab;
  - faded done badges.
- The real database migrated with nothing pending: its user, 5 todos and
  2 projects are byte-for-byte unchanged.

**Surprises.**
- `getByRole('button', { name: 'Account' })` also matched "Create an
  account": substring matching, so the helper is exact.
- Radix menus move focus a beat after each key. Tests check focus after
  every key, and once more after the page settles.
- Screenshots caught rows mid fade-in; they now wait for animations.

## Change 06 — last two fixes (2026-09-29)

Re-verification of 71ea239 passed except two items, now fixed:
- **Sidebar count pills** were 4.34:1 in light mode (grey 500 on grey 100);
  axe flags them once a count has two digits. They now use grey 700 (and 300
  in dark). The axe scan has a project with ten open tasks; with the old
  colour it fails (`color-contrast (2)`), with the new one it passes.
- **Vite's ports** came from `vite.config.ts` literals. It now reads
  `WEB_PORT` (default 5203) and proxies to `PORT` (default 8103, the API's
  own variable) from the environment or `.env`. Checked on two free ports:
  the page served and `/api/health/ready` answered through the proxy.

Hiding "Created by / Last changed by" on phones was accepted by the
coordinator.

## Change 07 — tables from Excel or on screen (2026-09-29)

**Built.** Tables in modules (a PostgreSQL schema per module, a real table
per table), made three ways: start empty, paste a header row, or upload
Excel/CSV with sheet and header-row choice, suggested types and a dry run.
Includes:
- column changes with a rehearsal: values that don't convert are kept and
  flagged, never dropped;
- a spreadsheet-like grid: keyboard, range copy/paste, undo, autosave per
  cell with Keep mine / Keep theirs on a conflict;
- filter, sort, hide, reorder, resize and search, remembered per person;
- a side-panel form with comments, history and files;
- import into an existing table (add, or update matching a column);
- export of the view to .xlsx/.csv;
- each table's own paths in the OpenAPI document.

Tables appear in the sidebar under their module. Design: `openspec/changes/07-tables/design.md`.

**Verified.**
- `bun run check`; `bun run test` (80 API, 110 browser, including axe
  with the WCAG 2.2 AA tags).
- A fresh clone passes install, migrate, build, check and test, and git
  status stays clean.
- The dev servers were run on free ports: a todo was added through Vite, and
  a table was created and typed into.
- The README's table API was used by hand with curl.
- Three breaks on purpose were each caught: retype dropping values, a dry
  run that writes, and a stale version accepted.
- The real database was migrated (twice): its users, todos, projects, stars
  and sessions hash byte-identical; only migration 0005's row and seven
  empty tables are new.
- Screenshots: `docs/screenshots/tables-*-1440{,-dark}.png`.

**Found and fixed by the checklist.**
- `sort={}` was a 500: the filter and sort lists are now checked for shape
  (422).
- A double-clicked Comment posted twice.
- A double-clicked Add column showed a false "already a column" error.

Each now has a test.

**Gotchas.**
- Eden turns date-like strings into `Date`; the tables client uses
  `parseDate: false`.
- Bind JSON to Postgres as `${JSON.stringify(x)}::text::jsonb`.
- `@elysiajs/static` only serves files present at startup: restart after a
  build.
- Playwright's `request` under plain `bun` (outside the test runner) fails
  on `Set-Cookie`; sign up through the UI in ad-hoc scripts.

**Next.** Owner decisions in `docs/spec-changes-for-upstream.md` (change 07
list): record- vs cell-level conflicts, date order, and labelling
date-times as UTC. Then change 08, which rebuilds todos on tables.

## Change 07 — verification fixes (2026-09-29)

The verifier's record (`runs/07/elysia/VERIFY.md`, on 068b982) found values
changed silently, lost focus, a 500 and a contrast failure. Each fix below
has a test that failed before it:

- **F1:** phone numbers suggested as Whole number, stored without `+` and
  spaces. Number types now refuse text they'd read differently (a leading
  `+`, space-grouped digits, leading zeros), so the suggestion is Phone and
  the review count is honest.
- **F2:** flagged values exported as `NaN`/`#NUM!`. They are now written as
  typed.
- **F3:** in the choice picker, Enter-Enter emptied the cell and opened the
  next row's picker. The picker now starts on the current value (or "Keep"
  for a flagged one), and one key acts once. The same fix covers typing
  after Enter: a refocus queued by an earlier click was stealing focus from
  the picker.
- **F4:** closing the form left focus on BODY. It now returns to the row
  number, New record, or the grid.
- **F5:** a NUL gave a 500. It is now a 422 anywhere in a table request.
- **F6:** numbers past 15 significant digits were rounded. They are now
  refused (flagged in the grid, 422 in the API), and currency rounds on the
  decimal text.
- **F7:** the sample chips' contrast now passes. The tables axe scan covers
  light and dark, the upload review and an open picker.

The coordinator's other items, each also with a test:
- the README status;
- Cancel on a retype puts the saved type back;
- the form asks before discarding edits;
- the designer sets choice colours and descriptions;
- Date & time is shown in the viewer's local time. Imports and filters use
  the browser's zone.

**Found on the way.**
- An Excel date cell imported a day early east of Greenwich: SheetJS local
  Dates were sent as UTC instants.
- `GET /api/tables` fanned out 2N+1 queries at once. With the suite's many
  tables, Bun's pool sometimes stalled, so a grid never loaded (1 run in
  3), and shutdown then hung forever. Tables now load in two queries, and
  shutdown is bounded; five repeat runs were clean.
- A test race: `openTable` read rows before they loaded. The grid is now
  `aria-busy` while loading, and the tests wait for that.

**Checked.**
- `bun run check`; `bun run test`: 86 API tests and 117 browser tests.
- A fresh clone: install, migrate, build, check and test pass, and git
  status stays clean.
- Dev servers on free ports: a todo and a typed record added through Vite.
- The verifier's API cases by hand: every one is now a 4xx with a plain
  message.
- Breaks on purpose (F1 `+` rule, F2 export flags, F4 focus return): each
  caught.
- The real database: the migration is a no-op, and before and after are
  byte-identical. A production start is ready and stops on SIGTERM.

Not mine: sessions went from 3 to 11 and the todos' contents changed
between my two snapshots. The owner's preview runs against that database.

**Next.** Owner decisions in `docs/spec-changes-for-upstream.md` (07 #1–11).
Change 08 is being redesigned (schema changes after creation); not started.

## Change 07 — re-check fixes (2026-09-29)

The re-check of 484fabd (`runs/07/elysia/VERIFY-2.md`) confirmed F1–F4, F7,
the five UX items, the time zones and stability. The rest is now fixed, each
with a test that failed first:

- **F6:** JSON numbers were rounded when the body was parsed, before any
  check. The table routes now read bodies with `exactJson`: a literal with
  more than 15 significant digits stays as its text. So 9007199254740991 is
  saved exactly, and 0.12345678901234567 is refused.
- **D77:** Currency 12.345 is refused (so kept flagged), not rounded; the
  same for a Date with a time of day, and a Date & time finer than
  milliseconds.
- **F8:** Excel's 09:15 arrived as 09:14:59, because the browser truncated.
  Both browser and server now round to the nearest second, checked over
  every quarter hour of a day.
- **F5:** a NUL in `:module`/`:table` gave a 500 on a listening server,
  where the hook sees params still encoded. The raw path is now checked
  too, and the test runs against the real server.
- **`timeZone`** is now in the published document.
- **Keyboard:**
  - focus returns after Keep editing, rehearsal Cancel and the remove
    dialog;
  - a new type always shows its rehearsal ("All 3 values will convert");
  - a double-click on Add row adds one row and keeps its editor (the first
    click moved the button, so the second landed on the new row);
  - undoing a paste removes the rows it added.
- "Add 1 row?" is now singular.

**Checked.**
- `bun run check` and `bun run test`: 93 API tests and 121 browser tests.
  The table suite passed three runs in a row.
- A fresh clone passes install, migrate, build, check and test, and git
  status stays clean.
- The dev servers ran on free ports.
- The verifier's API cases by hand.
- Breaks on purpose (the exact-JSON parser, currency rounding, undo of added
  rows): each caught.
- The real database: the migration is a no-op, and before and after are
  identical.

**Next.** Owner decisions in `docs/spec-changes-for-upstream.md`. Change 08
is not started.

## Change 07 — third-check fix F9, D78 and spec sync (2026-09-29)

The third check (`runs/07/elysia/VERIFY-3.md`) passed everything except F9.
Each fix below has a test that failed first:

- **F9:** a value of the wrong JSON shape was stored changed, with a 201.
  One shape check now wraps every type's parse: an object or a list is a
  422 naming the column (Multiple choice takes a flat list). A write's
  body, and its `values` and `flagged`, must be JSON objects, checked in
  Elysia's transform hook. Exponent literals (1e-400) are read as text and
  written out exactly, and underflow, overflow and subnormals are refused.
- **Size:** Text holds at most 10,000 characters (Long text 1,000,000). A
  request declared over 64 MB is a JSON 413, and one without a length is
  411. Found on the way: Bun 1.3.9 stalls at full CPU reading large
  chunked bodies, even in a bare `Bun.serve`.
- **D78:** CSV and .xlsx exports are exact. A percentage's .xlsx cell was
  divided in floating point (0.000000001% became 1.0000000000000001e-11);
  it is now divided on the decimal text. 1e-400 is flagged when typed,
  pasted, entered in the form or imported.
- **Spec sync:** 07's proposal; the new 08-change-tables and
  09-table-history; 10-rebuild-on-tables (was 08); the README product rows,
  CHANGELOG.md and ENGINEERING.md.

**Checked.**
- `bun run check` (10 changes valid) and `bun run test`: 97 API tests and
  123 browser tests.
- A fresh clone passes install, migrate, build, check and test, and stays
  clean.
- The real server by hand: 411, 413, 422 for shapes and oversized text,
  and it stays healthy.
- Breaks on purpose (the shape check, the body check, exponent reading):
  each caught.
- The real database: the migration is a no-op, and before and after are
  identical.

**Next.** Change 08 (change tables) is not started.

## Change 07 — fourth-check fixes F10–F12 (2026-09-29)

The fourth check (`runs/07/elysia/VERIFY-4.md`) passed F9, the size limits,
.xlsx exactness and the spec sync. Each fix below has a test that failed
first:

- **F10:** Percent changed by ×100 between Excel and the app.
  - CSV now holds plain exact values (D78): no symbol, grouping or %, a
    percentage as 12.345, and date-times with their seconds.
  - A CSV file is read exactly as written (SheetJS's `raw`). Found on the
    way: it had turned 00042 into 42 and read 12/03/2019 as 3 December.
  - A cell Excel shows as 12.5% arrives as "12.5%". An .xlsx date-time keeps
    its seconds, and a whole number past 15 digits is a text cell.
  - Round-trip tests re-import CSV and .xlsx exports into the same table
    for every type: "0 to update".
- **F11:** a new table and its rows are one request and one transaction,
  so a failed import leaves no empty table. The designer shows the
  50,000-row limit before anything is made, and holds its button while it
  runs.
- **F12:** a plain decimal that underflows is refused, like every other
  form.
- Text limits count characters (code points).

**Checked.**
- `bun run check` (10 changes valid) and `bun run test`: 100 API tests and
  127 browser tests.
- A fresh clone passes and stays clean.
- Breaks on purpose were each caught:
  - CSV display text (caught by the export tests);
  - SheetJS parsing CSV cells (caught by the round trip);
  - no row-limit check (caught by the create-with-rows test);
  - underflowing literals.
- The real database: the migration is a no-op, and before and after are
  identical.

**Next.** Change 08 is not started.
