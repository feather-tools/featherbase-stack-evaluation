# Elysia change 01 — acceptance re-check of the follow-up rounds

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/relaxed-bhaskara-aae24b`, HEAD **fbf0a19** ("Show loading and load failure instead of an empty list"), confirmed on the branch ref and in the clone
- Fresh clone: `scratchpad/recheck-elysia-fbf0a19`, nothing built beforehand
- Environment: Bun 1.3.9, PostgreSQL on localhost:5432, throwaway DB `todo_elysia_t_recheck` supplied through the git-ignored `.env` as the README describes (dropped afterwards). `todo_elysia` and `todo_elysia_dev` were not touched.
- Production server: `PORT=56530 bun run start` (OS-picked port). `lsof` showed the listener was bun PID 98415, a child of my launcher 98413.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Every control was found by role + exact accessible name.

**Verdict: ACCEPT.** No FAILs. The three defects from the first verification (double submit, "No todos yet" while loading, a failed load looking empty) are fixed. So are the two minor API findings (plain-text 404s, misleading "blank" message for a numeric title) and the two traceability MUST gaps. One observation is listed at the end for the owner to classify.

## 1. README walk-through, in order

| Step | Command | Exit | Time | Notes |
|---|---|---|---|---|
| install | `bun install --frozen-lockfile` | 0 | 1 s | |
| browser | `bunx playwright install chromium` | 0 | 0 s | already present |
| migrate | `bun run db:migrate` | 0 | 1 s | "Migrations applied" |
| build | `bun run build` | 0 | 1 s | |
| check | `bun run check` | 0 | 3 s | `tsc` + `openspec validate`: 6 passed, 0 failed |
| test | `bun run test` | 0 | 8 s | **API 11 pass / 0 fail; browser 24 passed** (35 total) |
| start | `PORT=56530 bun run start` | running | < 2 s | `GET /api/todos` → `[]` |

After the run: `git status --porcelain` → **0 lines** (0 tracked files modified; `dist/`, `.env` and test output are ignored). The tests left no `todo_elysia_t_*` databases behind, and ports 8113/8114 were free afterwards.

## 2. Browser checks against the production start

| Check | Result | Evidence |
|---|---|---|
| "No todos yet" on an empty list | PASS | message visible, 0 list items |
| Enter pressed twice quickly in "New todo title" (no throttling) | PASS | server rows = 1, UI rows = 1 |
| Enter pressed twice quickly, POST delayed 600 ms | PASS | server rows = 1, UI rows after reload = 1; button "Add" disabled while the add was in flight |
| Done view, 2 done + 3 open, un-mark one, PATCH **held** until checked | PASS | before: "Done 2" / "Open 3", view `[T3, T1]`. Before the server replied, T3 left the view in 1 ms and the buttons read "Done 1", "Open 4", "All 5". After release, server T3.done = false |
| Open filter when every todo is done | PASS | "No open todos" visible, 0 items, no "No todos yet"; counts All 5 / Open 0 / Done 5 |
| Done filter with nothing done (extra) | PASS | "No done todos", 0 items |
| Loading: list `GET` held 1.5 s by a Playwright route (2 todos exist) | PASS | `role=status` "Loading todos…", "No todos yet" count 0, no filter empty message. After release: 2 items, status gone |
| Load fails: list `GET` fulfilled with 500 | PASS | `role=alert` "Couldn't load the todos. Reload the page to try again.", "No todos yet" count 0, no loading status |
| Load fails: network aborted (extra) | PASS | same alert, no "No todos yet" |

## 3. API probes (production server)

| Probe | Status | Body |
|---|---|---|
| `GET /api/nope`, `POST /api/nope`, `GET /api/todos/:id` (no such route), `GET /api/todos/1/extra` | 404 | `{"error":"Not found"}` |
| `GET /nope`, `GET /assets/missing.js`, `DELETE /whatever` (outside /api) | 404 | `{"error":"Not found"}` |
| `POST {"title":42}` / `PATCH {"title":42}` | 422 | `{"error":"Title must be text"}` (previously "Title can't be blank") |
| `POST {"title":true}` / `{"title":null}` | 422 | `Title must be text` |
| `POST {}` / body `[1,2]` | 422 | `Title is required` |
| `POST {"title":"   "}` | 422 | `Title can't be blank` |
| NUL title: add `"a\u0000b"`, add `"\u0000"`, rename `"x\u0000"` | 422 | `{"error":"Title can't be saved: it contains a character that isn't allowed"}` |
| `PATCH {"done":"yes"}` | 422 | `Done must be true or false` |
| malformed JSON (add, rename) | 400 | `Request body is not valid JSON` |
| `PATCH /api/todos/abc` | 422 | `Invalid request` |
| `DELETE /api/todos/99999999999999999999`, `PATCH /api/todos/999999` | 404 | `Todo not found` |

26 responses. All 23 error responses are `application/json` with exactly `{error: string}`. A regex scan for SQL words, driver/DB names, error codes and stack frames matched **0 bodies**. The server log contained only the listen line.

## 4. Traceability against the canonical spec

Test ids: **A** = `tests/api/todos.test.ts` (11), **B** = `tests/e2e/todos.spec.ts` (24). 35 total, matching the run.

### Scenarios → tests (judged by assertions)

| Spec | Scenario | Tests |
|---|---|---|
| basic-todos | Add | A "Scenario: Add" (top of list); B "Add — choosing Add"; B "Add — pressing Enter" |
| basic-todos | Blank title (add or rename) | A "Blank title — adding" (422, list empty); A "Blank title — renaming" (422, old title kept); B "Blank title" (Enter on spaces adds nothing; rename to spaces: Save disabled, Enter, Cancel, reload → "Buy milk") |
| basic-todos | Add is unavailable while blank | B (disabled when empty and when spaces, enabled after typing) |
| basic-todos | Order stays put | A and B "Order stays put" (B also after reload) |
| basic-todos | Rename with the button | A; B "— choosing Save" (+ reload); B "— pressing Enter" |
| basic-todos | Cancel a rename | B "— choosing Cancel"; B "— pressing Escape" (both + reload) |
| basic-todos | Rename by double-clicking | B |
| basic-todos | Delete | A; B (+ reload) |
| basic-todos | Toggle done | A; B (both directions, each + reload) |
| basic-todos | Filter | B (Done, Open, All) |
| basic-todos | Counts follow my changes | B. It now holds the PATCH, so "straight away" is proven before the server replies (this was *partial* in the first verification) |
| basic-todos | No todos yet | B |
| basic-todos | Loading or failed, not empty | B "— while loading" (GET held: status "Loading todos…", no "No todos yet"); B "— when loading fails" (500: alert, no "No todos yet") |
| basic-todos | Nothing done yet | B |
| basic-todos | Come back later | A (new DB client + app, same list); B "— reload"; B "— restart" (real server stop/start) |
| technical | A title the database can't store | A (add: 422, exact message, nothing saved); A "— renaming"; B (alert text, nothing added) |

**16 / 16 scenarios covered.**

### MUST sentences no scenario covers → tests

| MUST sentence | Tests |
|---|---|
| Add by choosing Add **or pressing Enter** | B "Add — pressing Enter" |
| Whitespace at either end is removed | A "Scenario: Add" (`'  Buy milk \t'` → `Buy milk`); API only |
| Newest first | A "Scenario: Add"; B "Add — choosing Add" |
| Shared list: changes made elsewhere appear on reload | B "The list is shared: changes made elsewhere appear when I reload" (was a GAP) |
| Rename: Save **or Enter** saves | B "Rename with the button — pressing Enter" |
| Save unavailable while the title is blank | B "Blank title" (`toBeDisabled`) |
| Filter: all / open / done, with counts | B "Filter" (Open, All, "All 3"); B "Counts follow my changes" |
| Empty message "in the current filter" (Open) | B "Nothing done yet — the same for Open when every todo is done" (was a GAP) |
| Technical: errors don't reveal internals (beyond NUL) | A "Requirement: a database failure shows nothing about the database" (500 → exactly `{"error":"Something went wrong"}`) |

**9 / 9 scenario-less MUST sentences covered. No MUST gaps.**

### Tests → scenario or design.md "Built beyond the spec"

- 30 tests are named after a scenario and assert it: A 10, B 20.
- B "Add — pressing Enter twice quickly adds it once" maps to design.md "One add at a time… (tested under *Scenario: Add*)".
- B "The list is shared…" and B "Nothing done yet — the same for Open…" map to design.md "Two tests are named after spec sentences rather than scenarios, at the owner's request".
- A "Requirement: a database failure…" maps to design.md "One test beyond the scenarios: *Errors don't reveal internals*…".

**Unmapped tests: none.** design.md now lists the two API tests the first verification flagged.

### Coverage notes (not gaps)

- Whitespace trimming is asserted only at the API, not through the page.
- B "Rename by double-clicking" checks the list but does not reload.
- These design.md "Built beyond" items are declared untested: 404s, the individual validation messages, list opens on All, rename autofocus. §3 exercised the messages and 404s by hand.

## 5. Spec files vs canonical (`featherbase-stack-evaluation/spec`, at 00716df)

| Compared | Result |
|---|---|
| `openspec/changes/01-basic-todos/specs/` (basic-todos + technical) | identical (`diff -r`, no output) |
| `ENGINEERING.md` | identical |
| rest of `openspec/` | identical except `01-basic-todos/design.md` and `tasks.md`, which are the implementation's own |
| tracked `.DS_Store` | none |

## Observation (not a FAIL; owner to classify)

1. **Filter counts read 0 while the list is loading or after it failed to load.** The buttons show "All 0 / Open 0 / Done 0" next to "Loading todos…" or the failure alert (`App.tsx` counts `todos`, which starts as `[]`). The spec's loading rule covers only the empty message, so this is not a literal violation. But "show how many todos each filter holds" is momentarily wrong: a user with todos sees "All 0" until the list loads, or indefinitely after a failure.

## Cleanup

- The production server was stopped with SIGTERM (PID 98415). Port 56530 was freed and the launcher exited.
- `todo_elysia_t_recheck` was dropped. Only `todo_elysia` and `todo_elysia_dev` remain, and no `todo_elysia_t_*` databases were left by the tests.
- No processes from the clone remain.
- The clone's working tree is clean at fbf0a19.
- Scripts and logs are in the scratchpad: `rchk-elysia-browser.mjs`, `rchk-elysia-probe.mjs`, `rchk-elysia-logs/`.
