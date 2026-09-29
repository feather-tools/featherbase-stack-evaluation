# AdonisJS changes 02–05: stop-point verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/elegant-driscoll-0b43f6`, HEAD **cae9b8f** ("Everyday usability: keyboard and focus, current-only feedback, any screen, screen readers"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-adonis-05`, nothing built beforehand. A second scratch clone `scratchpad/adonis-01` was checked out at the accepted change-01 commit **01a863d** for the upgrade check.
- Environment: Node 24.12.0, npm 11.6.2, Homebrew PostgreSQL 17 on :5432. The verifier used its own throwaway databases `todo_adonis_t_v05a` (upgrade) and `todo_adonis_t_v05b` (README, tests, dev, production). For the outage it used a private PostgreSQL 17 cluster it started itself (`initdb` in the scratchpad, TCP only, OS-picked port 58305). All were removed afterwards. `todo_adonis` was only read (selects), and `todo_adonis_dev` was not touched.
- Ports: every one OS-picked (50735 production, 53237 change-01 production, 57953 upgraded-DB production, 58372 outage production, 58492 dev, 58305 private PostgreSQL). `lsof` showed each listener was a process this verifier started, and each was stopped at the end. The app listens on IPv6 `[::1]` only.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`, with scripts in `scratchpad/ad/` (`browse-02-04.mjs`, `browse-05.mjs`, `browse-screens.mjs`, `browse-outage.mjs`, `browse-upgrade.mjs`, `api-probe.mjs`). Controls were found by role and exact accessible name. axe-core came from the repo's own `node_modules/axe-core`.
- Specs: the canonical `spec/openspec/changes/01–05` and `spec/ENGINEERING.md` (all sections except change 6). The builder's gap log `docs/spec-changes-for-upstream.md` (items 1–21) was read, and its choices are treated as interpretations.

## Verdicts

| Change | Verdict | Why |
|---|---|---|
| 01 (regression only) | no regression | All 01 tests pass. The verifier's own browser pass also works: double-click rename, Escape, toggle, filters, delete, reload, and one add per double Enter with a delayed request. NUL titles and bad ids are 4xx |
| **02 Users** | **ACCEPT** | Every scenario passes in the browser and the API, including a 4-way sign-up race (one 201, three 422). The password appears in no response (169 API + 162 browser responses). Tests trace |
| **03 Priority and contracts** | **ACCEPT** | The document is valid OpenAPI 3.1 under three validators and usable alone. Bad priority refused, nothing changed. A server-built bad response becomes 500, proven by breaking the check. Separate migration command; production start uses `DATABASE_URL`. Upgrade keeps every todo byte-identical |
| **04 Projects and reliable editing** | **ACCEPT** | All 12 scenarios pass, including competing edits in two contexts, deleted-elsewhere, retry after a network failure, lost reply (one todo), and a real database outage with readiness 503 → 200. Every huge, fractional or negative id is 4xx |
| **05 Everyday usability** | **NOT YET** | F1: after cancelling the rename of a todo someone else deleted, focus lands on nothing. F2: sign-up errors are never announced to a screen reader. Every other check passes: keyboard walk, current-only feedback, 320/390/1440/200% layouts, "Hear an error", axe 0 violations on 7 states |

### FAILs

**F1 (05, *Everything by keyboard*: "After … cancelling … focus MUST land on a sensible, enabled control, never on nothing").** Steps: open Rename on a todo, someone else deletes it, press Enter to save. The message "This todo was deleted by someone else, so it can't be saved." appears, the text is kept, and focus is in "Todo title" (all correct). Then **Escape** leaves `document.activeElement` as `<body>` 1.2 s later. Choosing **Cancel** by keyboard does the same. The mouse path in `browse-02-04.mjs` agrees (BODY). Cause: `RenameForm.cancel()` calls `onDone()` (whose `focusFirst` targets this todo's Rename button, which still exists) *before* `await reloadList()` removes the row, so the focused button disappears. The builder's test "Someone deleted it" clicks Cancel and checks "No todos yet." but never checks focus. Every other listed action lands correctly: add → "New todo title"; save, Escape, Cancel → that todo's Rename; delete → the next todo's Delete; Retry → "New todo title"; Save mine anyway → that todo's Rename.

**F2 (05, *Screen readers can follow*: "hear errors and outcomes once each").** Sign-up field errors are not announced. They are "That email is already taken", "Use at least 8 characters" and "Enter a valid email address". Each is a plain `<span>` tied to its field by `aria-describedby`, with no `role="alert"` or live region. Focus stays in Password after pressing Enter, or on `<body>` after clicking "Sign up". So a screen-reader user hears nothing, and for "email taken" the error isn't even on the focused field. Evidence: `getByRole('alert')` count is 0 and live regions are `[]` (`browse-05.json`). By contrast, the sign-in error "The email or password is wrong" is a `role="alert"`, and every todo and project error is announced once. The spec's scenario covers only the title field; this is the requirement's MUST. The builder's 02 Built-beyond list claims "Sign-in and sign-up errors tied to their field (`aria-describedby`)", which is true but not announced.

## 1. README in order, fresh clone

| Step | Exit | Time | Notes |
|---|---|---|---|
| `npm ci` | 0 | 4 s | 0 vulnerabilities |
| `npx playwright install chromium` | 0 | 1 s | already present |
| `cp .env.example .env && node ace generate:key` | 0 | < 1 s | |
| set `DATABASE_URL` (→ `todo_adonis_t_v05b`), create the DB | — | — | |
| `npm run migrate` | 0 | 1 s | 5 migrations; Lucid regenerates `database/schema.ts` (unchanged, so the checkout stays clean) |
| `npm run check` | 0 | 9 s | tsc (server + inertia), eslint, `openspec validate` 6/6 |
| `npm test` | 0 | 53 s | **153 passed** (83 functional + 67 browser declared, 3 more from loops); no `todo_adonis_t_*` left behind |
| production: `npm run build`, `cd build && npm ci --omit=dev`, `.env` (NODE_ENV=production, PORT), `node ace migration:run --force`, `node bin/server.js` | 0 each | 3 s + 3 s | readiness 200, `/api/todos` 401, `/` → 302 `/login` |

`git status --porcelain` showed 0 lines after the README steps, after `npm run dev`, after every migration (the verifier's upgrade runs included), and after each mutation was restored.

**Dev commands (#2):** `PORT=<free> npm run dev` starts (Vite inside the Adonis server; Tuyau regenerates `.adonisjs/client/registry` identically). The verifier signed up, added a todo, and it persisted after reload, with 0 console errors. *Observation:* `node ace serve --hmr` did not exit within 2 s of SIGTERM to it and its npm parent; it needed SIGKILL (dev only).

**Stop (#8):** SIGTERM stops the production server in 0.08 s and frees the port. After a restart on the same port, all todos are there and readiness is 200.

**README HTTP client flow (02 technical):** the README's literal curl commands work against the production build. They cover the cookie jar, the `XSRF-TOKEN` decode, sign-up → sign-out → sign-in, add with `Idempotency-Key`, project create, move, `?project=&filter=open`, done+priority, delete, and sign-out → 401.

## 2. Upgrade keeps data (03 technical, 02, 04)

1. The 01a863d clone (change 01) was built and started the production way on `todo_adonis_t_v05a` (its own `migration:run --force`, then `node bin/server.js`). Through its API the verifier added 11 todos: "Pay rent", "Buy milk", "Call Sam", "Draft report", "Old typo titel", "To be deleted", "  Spaced   out  ", a 230-character title, "Tabbed\ttitle", "Emoji 😀 party 🇮🇳", and "line one\nline two". It marked 2 done (Pay rent, Call Sam), renamed one ("Old typo titel" → "Old typo title") and deleted one. 10 remained, and the server was stopped with SIGTERM.
2. `node ace migration:run` from cae9b8f on the same database (`DATABASE_URL` in the shell) applied 3 migrations, exit 0. `id, title, done, created_at, updated_at` are **byte-identical** for all 10, in the same order. Every todo has priority `normal`, no project, `created_by_id`/`last_changed_by_id` null, `version` 1 and no idempotency key.
3. A second run said "Already up to date", exit 0. A full dump of rows, `adonis_schema`, users, projects, tables and column definitions is **identical**.
4. cae9b8f's production start against the upgraded database, in the browser: the old todos show no "Added by"/"Last changed by", done states are kept, and each shows Normal / No project. The 230-character and two-line titles are listed under **Titles to fix** ("Title can't be longer than 200 characters (this one has 230)", "Title can't contain line breaks"), unchanged (`screens-adonis/upgraded-list-1440.png`).

The builder's own proof is an automated upgrade test (`tests/functional/upgrades.spec.ts`): populated database, second run no change, failed run retried. It could not use the real database (below).

### The real database `todo_adonis` (read-only)

- **At 15:47:37 (start of verification)**, it was as the builder reported. Tables `adonis_schema`, `adonis_schema_versions` (version 2) and `todos`, with no `users` or `projects`. `todos` had 0 rows and only `id, title, created_at, updated_at` (no `done`). `adonis_schema` had 1 row: `database/migrations/1790588618512_create_todos_table`, batch 1, 2026-09-28 15:13:46. That is the abandoned run-1 migration, a name this branch doesn't have.
- **At 16:21 (end)**, it had changed, **not by this verifier**. The verifier only ran selects against it; all its migrations targeted `v05a`, `v05b` or the private cluster. Someone cleared it and applied this branch's 5 migrations at **15:48:48**, then seeded it at **15:49:27**. The seed is 2 users (`real-owner@example.com`, `real-colleague@example.com`), 2 projects ("Home2", "Errands") and 9 todos (ids 1–4, 6–10; id 5 deleted), with priorities, projects, done states and creators/last changers set. It was then edited in the app at 16:09–16:11: id 10 "new High Priority item" added, and ids 4, 6, 7, 8, 9 changed. The leftover table and the stale `adonis_schema` row are gone. Presumably the owner or coordinator did this. Snapshots: `scratchpad/ad/real-before.txt`, `real-after.txt`.
- The builder's transcript shows it took the owner's "Try again" (14:14) as a go-ahead to rename the leftover table in the real database. The session's permission guard refused it (as `docs/progress.md` says), so the builder did not change it.

## 3. Scenarios: browser (B, by accessible names) and API (A)

| Change | Scenario | Result | Evidence |
|---|---|---|---|
| 02 | Create an account | PASS (B, A) | `/signup` → "Email"/"Password" → "Sign up" → heading "Todos", "Sign out", own email shown. API 201 `{data:{id,email}}` |
| 02 | Email already used | PASS (B, A) | Upper-cased and padded email: "That email is already taken" beside Email (`aria-invalid`), still signed out. API 422 `database.unique`. 4 simultaneous sign-ups: 201, 422, 422, 422 (no 500) |
| 02 | Sign in | PASS (B, A) | "Sign in" → list. API 200 (email in any case) |
| 02 | Wrong password | PASS (B, A) | alert "The email or password is wrong", no "New todo title". API 400 `E_INVALID_CREDENTIALS`, and the same answer for an unknown email |
| 02 | Not signed in | PASS (B) | `/` → `/login`, heading "Sign in", no "Todos" list |
| 02 | Sign out (requirement) | PASS (B, A) | back to "Sign in", still signed out after reload. API 204, then 401 |
| 02 | Someone else changes my todo | PASS (B, two contexts; A) | "Added by ann-…", "Last changed by bob-…" after bob renames it. Marking done also counts |
| 02 | Todos from before accounts | PASS (B, A) | §2 step 4 |
| 02 | API without signing in | PASS (A) | GET/POST/PATCH/DELETE todos, GET/POST projects, titles-to-fix → 401 `{"errors":[{"message":"Sign in first","code":"E_UNAUTHORIZED_ACCESS"}]}`; a forged session cookie → 401 |
| 02 | Look for my password | PASS (A, B) | 0 hits in 169 API responses (headers and bodies) and 162 browser responses. Stored as `$scrypt$n=16…` (133 characters) |
| 03 | Make it urgent | PASS (B, A) | row "Priority" → High; value `high` after reload, done kept, index unchanged; priority kept through a later done toggle |
| 03 | Add without choosing | PASS (B, A) | "New todo priority" starts Normal; "Call Sam" is `normal` |
| 03 | Upgrade my list | PASS | §2 |
| 03 | Use the API from the document alone | PASS | See "OpenAPI 3.1" below |
| 03 | A bad priority | PASS (A) | add, change, change+done+title, `null`, `"HIGH"` → 422 "Priority must be low, normal or high"; the full list is identical before and after |
| 03 | The server builds a bad response | PASS (test + production) | Mutation 1 (§4). Production: a todo title blanked directly in the throwaway DB → `GET /api/todos` and `PATCH` that todo return 500 `{"errors":[{"message":"Internal server error"}]}`, and the log says "Response breaks the API contract: todos.index 200 body doesn't match its schema" |
| 03 | Upgrade a populated database | PASS | §2 |
| 04 | Create a project | PASS (B, A) | "New project title" + "Create project" → link "Home … 0" under navigation "Projects" |
| 04 | Move a todo | PASS (B, A) | row "Project" select Home → Errands; in the Errands view: priority High and Done kept; gone from Home. "No project" takes it out |
| 04 | One project's open work | PASS (B, A) | Errands + Open → only the open Errands todo; filters "All 2", "Open 1", "Done 1"; `aria-current` on both the project and the filter. API `?project=&filter=open` counts `{all:2,open:1,done:1}` |
| 04 | Delete a busy project | PASS (B, A) | alert "“Errands …” still has todos. Move or delete them first."; still listed; projects and todos dumps identical. API 409 `E_PROJECT_NOT_EMPTY` |
| 04 | Manage projects (rename, delete empty) | PASS (B, A) | "Rename project" → "Project title" → Save; "Delete project" removes an empty one |
| 04 | A title that's too long | PASS (B add, rename, project; A) | alert "Title can't be longer than 200 characters (this one has 201)", text kept, `aria-invalid=true`, nothing saved |
| 04 | Emoji count as characters | PASS (B, A) | 200 characters with 😀 👨‍👩‍👧 🇮🇳 👍🏽 é̃ (UTF-16 length 215) saved exactly, for todos and projects |
| 04 | Line breaks (requirement) | PASS (A) | `\n`, `\r`, U+2028, U+0085 inside → 422 "Title can't contain line breaks"; leading/trailing newlines trimmed; NUL (add, rename, project, project rename) → 422 |
| 04 | Someone saved first | PASS (B, two contexts; A) | alert "Someone else renamed this todo while you were editing. Their title: “Race … by Sam”", my text kept, "Save mine anyway" saves, focus → that todo's Rename. API: 409 with `current`; two simultaneous saves from one version → one 200, one 409 |
| 04 | Someone deleted it | PASS (B, A) | "This todo was deleted by someone else, so it can't be saved.", text kept, Save unavailable, not recreated (API 404). Focus after Cancel: **F1** |
| 04 | The server can't be reached | PASS (B, PATCH aborted) | "Couldn't reach the server, so this wasn't saved.", text kept; "Retry" sent exactly 1 PATCH and saved |
| 04 | The reply is lost | PASS (B: `route.fetch()` then abort; A) | server had 1 after the lost reply; Retry → still exactly 1 after reload. API: same key → 201 then 200 with the same id; 3 simultaneous → 201, 200, 200, one todo |
| 04 | The database goes away and returns | PASS (B, own cluster stopped and started) | add, rename and done each refused with "The database is unavailable, so nothing was saved. Try again in a moment."; text kept, checkbox reverted, "Retry" offered. After restart: a new add works; an add refused during the outage and retried after it saves exactly once; all earlier todos present, no app restart needed |
| 04 | Database down (readiness) | PASS | `/health/ready` 503 `{"ready":false,…"Connection failed"…}` during the outage, 200 before and after. Unmigrated → not ready is covered by the builder's test (read, not rerun) |
| 05 | Work without a mouse | PASS (keyboard only) | Add ×2 (focus stays in "New todo title", typing continues), rename via Enter (→ that todo's Rename), Escape cancel (→ Rename), Cancel button (→ Rename), Enter on Delete (→ next todo's Delete), Space ticks Done, type-ahead "h" sets High. API counts `[1,1,1,1,0,0]`: each action happened exactly once. Every tab stop showed a visible outline (`solid 2px` or shadow) |
| 05 | (req.) retry and conflict by keyboard | PASS | Retry → "New todo title"; "Save mine anyway" → that todo's Rename |
| 05 | (req.) cancel after a deletion elsewhere | **FAIL (F1)** | Escape and Cancel both → `<body>` |
| 05 | (req.) projects by keyboard | PASS | create (focus stays in "New project title"), move by type-ahead in "Project" (→ next row's Project select), open a project link with Enter |
| 05 | A success, then a problem | PASS | "Saved" after an add, then a 201-character rename: exactly 1 alert tied by `aria-describedby` to "Todo title", status line empty, "Saved" nowhere. A failed one-click change (503 on Done): message inside the row, tied to its controls, checkbox reverted; the next success clears it |
| 05 | A phone with long titles | PASS | 320, 390, 1440 and 720@2x (200% of 1440): scrollWidth equals viewport, all 89 / 36 / 34 controls inside it (list, long-title project view, open rename editor). At 390, on a 170-character unbroken title: priority, done, rename, move out and delete all work |
| 05 | Hear an error | PASS | too-long add: exactly 1 live region holds the message (`alert`), still 1 after pressing Enter again; "New todo title" `aria-invalid=true` and described by it; focus stays in the field |
| 05 | (req.) names and states | PASS | Done is a checkbox, chosen filter and project carry `aria-current`, 0 unnamed controls (`scratchpad/ad/aria-snapshot-05.yml`) |
| 05 | (req.) errors heard (sign-up) | **FAIL (F2)** | no alert or live region |
| 05 | axe (wcag2a/aa, 21a/aa, 22aa) | PASS | 0 violations and 0 needs-review on sign-in, sign-in error, sign-up errors, list with "Titles to fix", rename error, list in dark theme, and the list at 390 px (`scratchpad/ad/axe-05.txt`) |

**OpenAPI 3.1 (03).** `GET /api/openapi.json` (no sign-in) reports `"openapi": "3.1.0"` with 7 paths and 12 operations. It is **valid** under `openapi-spec-validator` (OpenAPIV31SpecValidator, 0 errors), `@apidevtools/swagger-parser` (valid), and `@redocly/cli` 2.55 lint with `--extends=spec` and `minimal` ("valid"). The `recommended` ruleset only asks for `servers` and `license`. Each operation lists every status with a schema: 400 malformed, 401, 403 CSRF, 404, 409, 422 with field errors, 500 generic, and 503 database. A client can tell 422 from 404 from 500 by status and schema. Security schemes give the session cookie and the `X-XSRF-TOKEN` header, and `info.description` explains the CSRF step. The builder's "document alone" test checks every response against the served document with Ajv 2020, and mutation 1 shows its enforcement tests bite. Unknown request fields are ignored (`additionalProperties: true`, gap 8).

**Bad input and ids (checklist #7; 04 "ids bounded").** All 4xx, never 500, never rounded (`scratchpad/ad/bad-input.txt`):
- Path ids `99999999999999999999`, `2147483648`, `9223372036854775808` and `0` → 404 `E_ROW_NOT_FOUND`. Ids `1.5`, `-1`, `abc` and `1e3` → 404 `E_ROUTE_NOT_FOUND`. The same holds for projects.
- `projectId` values `9223372036854775808`, `2147483648` and `1e30` → 422 "No such project" (max 2147483647). `2.5` → 422 `withoutDecimals`, `"1"` → 422, `-1` → 422 and `1e400` → 422. `2.0` is accepted as project 2: JSON has no distinct 2.0, so no rounding happens.
- `version` `1.5` and `99999999999999999999` → 422. `?project=99999999999`, `1.5`, `-1` and `abc` → 422. An unknown filter → 422.
- Malformed JSON, `null` or a JSON string → 400 "The request body isn't valid JSON". An array → 400. `{"title":5}` → 422.
- Unknown `/api` routes → 404 JSON. A non-UUID `Idempotency-Key` → 422. NUL in the sign-in or sign-up email → 422.
- No response anywhere showed SQL or a stack trace.

### Observations for the owner (not FAILs; each is the owner's call)

1. **Typing during a pending add is lost** (asked for). With the POST delayed 1.5 s, the field showed "First… more" while saving, and the reply cleared it to "": the add form's `setTitle('')` runs on success. This is the same as Elysia.
2. **A second change to the same todo while one is saving is silently dropped.** Tick Done and then choose a priority straight away (or 300 ms later, on an 800 ms network): only the Done PATCH is sent, the select snaps back, and the status says "Saved". The row ignores a second activation while busy (change 05 design). Nothing tells the person why.
3. **Text typed in "New todo title" while a project or filter view loads is erased** when the view arrives (Inertia visit remounts the form). The window lasts as long as the visit (about 10 ms locally), so a person would notice it only on a slow network.
4. **A page loaded during a database outage** (asked for). A signed-in `GET /` returns **500** with the generic "Something broke. The server hit an unexpected error… check the server logs" page, not "the database is unavailable" (`screens-adonis/outage-page-load.png`). `/login` still renders.
5. Focus after choosing a project or filter link by keyboard, and after signing up, goes to the page start (`<body>`). These are navigations, not among the spec's listed actions.
6. Counts while loading or after a failed load (open item #17): the filters keep their last values. A failed load shows the alert "Couldn't load the list. Check your connection and try again." **above the previous view's rows** (87 rows of All while Open was chosen). "Loading…" is shown while loading, and never "No todos yet".
7. `PATCH /api/todos/:id {}` → 200 and bumps `version` and last changer although nothing changed. This is the same as Elysia.
8. `Idempotency-Key` is not scoped to user or body. Bob reusing Ann's key with a different title gets Ann's todo back (200), and nothing is added.
9. A blank title stored directly in the database would make the whole list 500 for everyone (the response contract needs `minLength 1`), where "Titles to fix" would otherwise list it. The app can't create one (change 01 refused blanks), so this is info only.
10. Session cookies are `Secure` in production. That is fine on localhost; over plain HTTP on another host, sign-in would not stick (not tested).
11. FRAMEWORK-USAGE.md is accurate against the code except one stale detail: the reload is `only: ['todos','counts','projects','titlesToFix']`, not `['todos','counts']`.

## 4. Break-the-behaviour (changes 03–05, in the scratch clone, restored each time)

| # | Sabotage | Test(s) run | Result |
|---|---|---|---|
| 1 | response contract check off (`problem = null` in `enforce_contract_middleware`) (03) | functional `contract.spec.ts` | **caught**: both "The server builds a bad response" tests fail (expected 500, got 200) |
| 2 | Idempotency-Key ignored on insert (04 lost reply) | functional `reliable_editing_api`, browser `reliable_editing` | **caught**: 2 API + 1 browser "The reply is lost" tests fail |
| 3 | failed rename no longer clears the status line (05 current-only feedback) | browser `usability` | **caught**: "A success, then a problem" fails (expected 0 status text, got 1) |
| 4 | version condition dropped from the update (04 competing edits) | functional and browser reliable editing | **caught**: 2 API + 1 browser "Someone saved first" tests fail |

**Browser types from the contract (ENGINEERING, 03).** The verifier renamed `title` → `name` in `todoSchema` and the transformer, consistently on the server. The server's `tsc` passed, and the browser's `tsc -p inertia` failed at once with 5 errors in `todo_item.tsx`, with no regeneration step (`Data.Todo` is inferred from the contract-typed transformer). Restored.

## 5. Traceability (canonical 02–05 ↔ tests)

Tests: functional `users_api`, `contract`, `priority_api`, `upgrades`, `projects_api`, `reliable_editing_api`, `outage`, `readme_api`; browser `users`, `priority`, `projects`, `reliable_editing`, `usability`. Test names start with the scenario name.

**Scenarios → tests, checked against the assertions:** all 32 scenarios of 02–05 (9 + 7 + 12 + 4) have at least one test whose assertions match, with exact values (`deepEqual` of status and body, exact alert text, `inputValue`). "Use the API from the document alone" validates every response against the served document with Ajv. "The server builds a bad response" breaks the transformer (a fault past the handler) and is proven by mutation 1. Scenarios with only an API test: API without signing in, Look for my password (it also reads `/`, the Inertia page and `/login`), A bad priority, The server builds a bad response, both upgrade scenarios, and Database down. Scenarios with only a browser test: Not signed in, The server can't be reached, and all four 05 scenarios.

**MUSTs without a scenario:**
- Tested: sign out; password not stored as typed; changes also need sign-in; every request checked (null priority, array body); a failed migration can be retried; existing todos start without a project; rename and delete projects; line breaks refused; titles to fix listed and unchanged; readiness includes "migrated"; focus always visible; errors next to their field, including one-click row errors; states exposed; layouts at 320, 720 and 1440 px.
- Not tested, and failing: focus after cancelling on a deleted todo (F1); sign-up errors announced (F2).
- Not tested, and checked by hand here: the README's curl sign-in instructions (they work).

**Tests → spec:** tests beyond scenarios trace to requirement text or to the change's "Built beyond the spec" list.
- Requirement text: Manage projects rename and delete, taking a todo out, line breaks, titles to fix, keyboard after delete, retry and conflict, "states are exposed", axe.
- Built-beyond list: sign-up race (02); every route is in the contract, extra-field password hash, null fields, array bodies (03); adding in a project view, non-UUID key, nonexistent project 422, beyond-range ids, rename conflict that didn't touch the title, readiness on a missing migration (04); layouts at 320/720/1440 and dark theme (05).
- Not traced to either: "a change sent without a version is saved as before" (gap 13, the builder's interpretation), "adds with different keys are different todos", "Delete a busy project: the database refuses too, if a todo is moved in at the last moment" (robustness of the 04 requirement), and 01-technical carry-overs (NUL in the sign-in email).
- Built but unspecified, and not listed: the "Titles to fix" rows also appear in the main list (they are in both lists); project todo counts in the navigation are listed.

**design.md "Built beyond the spec":** present in 02 (12 items), 03 (8), 04 (11) and 05 (4), each marked polish or with a change. tasks.md is fully ticked (4/5/5/4, none open). FRAMEWORK-USAGE.md: see observation 11.

## 6. Spec files vs canonical

`diff -r` of `openspec/` (excluding design.md and tasks.md) against `spec/openspec` gives **identical** files for 01–05 and config. The only differences are in change 06, whose proposal and specs the coordinator rewrote after the builder's last merge (out of scope). `ENGINEERING.md` is identical except its change-6 section. The README product table has the same content (the builder's is Prettier-padded), and change 6's row text is older.

## 7. Framework findings (AdonisJS 7 ecosystem)

- **No OpenAPI generator** for AdonisJS 7 / Tuyau 1.x (`@tuyau/openapi` targets Tuyau 0.x). The builder assembled the document from VineJS 4's `toJSONSchema()` on the same validators and response schemas, and the result is valid 3.1 under three validators. That is the opposite of Elysia, whose native plugin emitted invalid 3.1.
- Response enforcement is custom but small: VineJS `validate()` plus deep-equality, because VineJS silently drops unknown fields. There is no strict mode for requests either, so unknown request fields are ignored.
- VineJS `maxLength` counts UTF-16 units, so a custom rule counts graphemes. `{{ choices }}` joins without spaces ("Filter must be one of: all,open,done", seen in a response).
- Browser types flow from the contract by inference through transformers and the generated `Data` types: a contract change breaks the browser type check immediately. The Tuyau route registry is committed and regenerated only by `npm run dev` after route changes.
- Lucid regenerates `database/schema.ts` after every migration. It stays byte-identical here, so fresh-clone and upgrade migrations leave the checkout clean.
- Bounded ids come from `router.matchers.number()` plus a range check in `findByIdOrFail`, and `.max(2147483647)` / `withoutDecimals()` in VineJS for body ids.
- The Knex pool fails fast when the database refuses connections (503 at once) and reconnects by itself. The verifier saw recovery without an app restart against a real stopped/started PostgreSQL.
- AdonisJS health checks (`DbCheck` plus a custom migrations check) give readiness. Shell environment variables override `.env`, which the verifier relied on for the upgrade and the builder noted as a hazard.
- The server listens on IPv6 `[::1]` only; production cookies are `Secure`; the session store is the cookie driver.

## 8. Builder timeline (transcript `4ef59011-…jsonl`, single session, model claude-opus-5-5)

All times IST. The session started at 14:05:58 with the launch prompt. Commits were amended after checks, so both times are shown: the author time (first commit) and the committer time (final amend, used as the change boundary).

| Change | Start | Author (first commit) | Committer (final) | Wall | Output tokens |
|---|---|---|---|---|---|
| 02 (+ real-DB attempt) | 14:05:58 | 13ad26f 14:32:05 | 14:38:35 | 32.6 min | 92,294 |
| 03 | 14:38:35 | 959a1bf 14:50:12 | 14:55:32 | 17.0 min | 65,939 |
| 04 | 14:55:32 | 8fd6b24 15:13:13 | 15:18:02 | 22.5 min | 105,374 |
| 05 | 15:18:02 | cae9b8f 15:31:24 | 15:38:08 | 20.1 min | 59,128 |
| after | 15:38:08 → 15:59:18 | report, owner Q&A, feedback | | | 11,864 |

- First "ready" report: 15:45:10, 99 minutes after launch; 02–05 were committed after 92 minutes. **Total output: 334,599 tokens.**
- Tool time: 38.6 min in total, 17.0 min of it test runs. Tools used: 272 Bash, 13 Write, 5 Read, 20 in-app browser calls, 56 Playwright MCP calls, 4 ToolSearch and 3 SendMessage.
- **Owner messages (4):**
  - 14:05:58: the launch prompt.
  - 14:14:23: "Try again", after a permission refusal. The builder read it as approval to rename the real DB's leftover table, and the guard refused again.
  - 15:48:56: "1" (keep 03–05).
  - 15:58:43: "Give the feedback on … docs spec changes for upstream, back to the parent agent".
- **Coordinator messages (1):** 15:45:13, asking it to finish change 02 only. It arrived after 05 was committed.
- **Automatic:** 3 "app was quit" resumes (14:17:03, 14:17:58, 15:45:48) and 1 cut-off resume (15:44:13).
- **No owner or coordinator guidance during the build of 02–05**, beyond "Try again".

## 9. Artifacts (scratchpad)

`/private/tmp/claude-501/-Users-siraj-Desktop-NonDropBoxProjects-featherbase--claude-worktrees-ecstatic-chaplygin-916fe1/ae92999e-d455-475b-b55e-fa21240a57c0/scratchpad/`:
- Screenshots in `screens-adonis/`, for each of `w320`, `w390`, `w1440` and `w1440-zoom200` (720 CSS px at device scale 2):
  - `-all-first-screen.png`: first screen of the list, with "Titles to fix".
  - `-all-full.png`: the full list.
  - `-long-project.png`: a long-named project with a 170-character unbroken title.
  - `-rename-long.png`: the rename editor open on a long title.
- Other screenshots: `w1440-dark.png`, `upgraded-list-1440.png` and `outage-page-load.png`.
- `ad/`:
  - Check results: `browse-02-04.json`, `browse-05.json`, `browse-screens.json`, `browse-outage.json`, `api-probe.json`.
  - Probe outputs: `bad-input.txt`, `all-responses.txt` (every API response), `browser-bodies.txt`, `openapi.json`, `axe-05.txt`, `tab-order-05.txt`, `aria-snapshot-05.yml`.
  - Snapshots: `up-before-core.txt`/`up-after-core.txt`/`up-full-{1,2}.txt` (upgrade), `real-before.txt`/`real-after.txt` (real DB).

## 10. Cleanup

- Stopped: the four production servers (change 01, cae9b8f on `v05b`, on the upgraded `v05a`, and on the outage cluster), the dev server (its `node ace serve` needed SIGKILL), and the private PostgreSQL cluster (data directory deleted). All ports were confirmed free.
- Dropped `todo_adonis_t_v05a` and `todo_adonis_t_v05b`. The remaining `todo_adonis*` databases are `todo_adonis` and `todo_adonis_dev` only.
- **Verifier slip:** a mistaken `createdb "<url>"` created a database named after the truncated connection URL, which was dropped at once. The login's password appeared in that command's NOTICE, in the verifier's own tool output only, not in any file. The login is unchanged; rotate it if that matters.
- The server also has an unrelated database named `postgres://postgres:postgres@127.0.0.1:5432/postgres…`, owned by `siraj`, which predates this run. It was left alone.
- The scratch clones remain in the scratchpad, each with a clean `git status`. A Chrome instance running at the end belongs to another session's playwright-mcp (started 15:45) and was left alone.
