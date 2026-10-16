# Elysia — change 01 independent verification (2026-09-29)

Branch `claude/relaxed-bhaskara-aae24b` @ `0633c08` (confirmed), fresh clone into
the verifier's scratchpad. Throwaway database `todo_elysia_t_verify` (admin login
from `secrets/elysia.env`), supplied via a git-ignored `.env` as the README
describes. `todo_elysia` and `todo_elysia_dev` untouched. Browser: Playwright
1.63 + Chromium from `acceptance/node_modules`, driving controls only by role +
exact accessible name.

**Verdict: ACCEPT** — every README step worked as written, every spec scenario
passed in a real browser against the production start, and no probe leaked SQL
or stack frames. Three defects outside the scenarios' literal wording are
recorded under Findings for the owner to classify.

## 1. Commands (README order, fresh clone, nothing pre-built)

| Step | Command | Exit | Duration | Notes |
|---|---|---|---|---|
| install | `bun install --frozen-lockfile` | 0 | 0.9 s | 138 packages; Bun cache warm |
| browser | `bunx playwright install chromium` | 0 | 0.5 s | already present |
| migrate | `bun run db:migrate` | 0 | 0.1 s | "Migrations applied" (Drizzle migrator) |
| build | `bun run build` | 0 | 1.4 s | Vite, 230 kB JS |
| check | `bun run check` | 0 | 2.1 s | `tsc` + `openspec validate` 6/6 |
| test | `bun run test` | 0 | 7.3 s | **API 12/12, browser 19/19** (31 total); no `todo_elysia_t_*` left behind; 8113/8114 free after |
| start | `PORT=<os-picked 51895> bun run start` | — | ~0.3 s to listen | `lsof` → bun PID 87840, child of my launcher |
| SIGTERM #1 | `kill -TERM 87840` | — | exited in 0.08 s | port freed; launcher exited too |
| restart | same port 51895 | — | ~0.3 s | `lsof` → PID 89816 (mine) |
| SIGTERM #2 | `kill -TERM 89816` | — | 0.08 s | port freed |

`PORT` is honoured (default 8103), so an OS-picked port was used; 8103/8113/8114
were free throughout.

## 2. Scenarios (browser, production start)

| Scenario / rule | Result | Evidence |
|---|---|---|
| No todos yet | PASS | empty DB → "No todos yet" visible |
| List opens on All | PASS | All `aria-pressed=true`, Open/Done false; again after reload |
| Add is unavailable while blank | PASS | Add disabled on "" and "   ", enabled on "x" |
| Blank title — add | PASS | Enter on "   " → 0 rows on server |
| Add (button) | PASS | "Buy milk" at top; field cleared |
| Add (Enter) + newest first | PASS | list = ["Second","Buy milk"] |
| Whitespace trimmed | PASS | "   Padded title   " → UI and server "Padded title" |
| Rename with the button (Save) | PASS | UI + server = ["Buy bread"] |
| Rename saves on Enter | PASS | server = ["Buy milk"] after Enter |
| Rename by double-clicking | PASS | editor opens prefilled "Buy milk"; Save → server "Buy bread" |
| Cancel a rename — Cancel | PASS | UI + server still "Buy milk" |
| Cancel a rename — Escape | PASS | UI + server still "Buy milk"; editor closed |
| Save unavailable while rename title blank | PASS | Save disabled for "   " and "" |
| Blank title — rename | PASS | Enter on "   " → server unchanged; Esc → UI "Buy milk" |
| Toggle done | PASS | check → UI/server true; uncheck → UI/server false |
| Delete | PASS | "Buy bread" gone from UI and server |
| Order stays put | PASS | [A4,A3,A2,A1] → rename A2 + done A1 → [A4,A3,"A2 renamed",A1], same after reload |
| Nothing done yet | PASS | Done filter with 0 done → "No done todos", no list rendered |
| Filter (Done / Open) + counts | PASS | names "All 5"/"Open 3"/"Done 2"; Done=[T3,T1], Open=[T5,T4,T2] |
| Counts follow my changes (Done view, 2 done/3 open, un-mark one) | PASS | T3 left the view in ~1 ms; "Done 1", "Open 4" |
| Come back later — reload | PASS | 5 todos, titles + done identical to server after reload |
| Second browser context sees same list | PASS | new context shows identical list |
| Changes in one context appear in another after reload | PASS | ctx2 add/delete/done → ctx1 after reload identical |
| Come back later — SIGTERM + restart | PASS | 5 todos (add, rename, delete, complete applied) identical before/after restart |
| A title the database can't store (UI, technical spec) | PASS | NUL typed into field → `role=alert` "Title can't be saved: it contains a character that isn't allowed"; nothing about the DB; field keeps text |

(My script first flagged the NUL row FAIL — its leak regex `/at /` matched
"th**at** isn't". The alert text is clean; recorded as PASS.)

## 3. Probes (README's HTTP API, production mode)

| Probe | Status | Body |
|---|---|---|
| POST title with NUL | 422 | `{"error":"Title can't be saved: it contains a character that isn't allowed"}` |
| PATCH title with NUL | 422 | same |
| POST / PATCH blank, empty, missing title | 422 | `{"error":"Title can't be blank"}` |
| POST numeric title `5` | 422 | `{"error":"Title can't be blank"}` (misleading message) |
| POST / PATCH malformed JSON | 400 | `{"error":"Request body is not valid JSON"}` |
| GET `/api/todos/:id` (existing, 999999, 99999999999) | 404 | plain text `NOT_FOUND` — no read-one route exists (README documents none) |
| PATCH 999999 / 99999999999 / 99999999999999999999 | 404 | `{"error":"Todo not found"}` |
| DELETE 999999 / 99999999999 / 99999999999999999999 | 404 | `{"error":"Todo not found"}` |
| PATCH / DELETE id `abc` | 422 | `{"error":"Invalid request"}` |
| PATCH / DELETE id `-1`, `1.5` | 404 | `{"error":"Todo not found"}` (coerced by `t.Number`) |
| PATCH `done:"yes"` | 422 | `{"error":"Invalid request"}` |
| PATCH `{}` / extra fields | 200 | unchanged todo; extras ignored |
| POST text/plain body | 422 | `Title can't be blank` |
| POST lone surrogate `\ud800` | 201 | stored as U+FFFD |
| POST 2 MB title | 201 | accepted — no length limit |
| GET `/api/nope` | 404 | plain text `NOT_FOUND` |

No response body contained SQL, driver text or stack frames (regex over every
body). Server log showed nothing but the listen line.

**Markup title finding:** `<b>x</b><img src=x onerror=window.__p=1>` displayed
literally; `window.__p` undefined; 0 `<img>` in the page.

## 4. Traceability

Canonical spec and the clone's `openspec/changes/01-basic-todos/specs/` are
byte-identical. 15 scenarios (14 basic-todos + 1 technical).

### Scenario / MUST → tests

| Scenario or MUST without scenario | API test | Browser test | Judgement |
|---|---|---|---|
| Add | Scenario: Add | Add — choosing Add; Add — pressing Enter | covered |
| Blank title (add + rename) | Blank title — adding; — renaming | Blank title | covered |
| Add is unavailable while blank | — | Add is unavailable while blank | covered |
| Order stays put | Order stays put | Order stays put | covered |
| Rename with the button | Rename with the button | — choosing Save; — pressing Enter | covered |
| Cancel a rename | — | — choosing Cancel; — pressing Escape | covered |
| Rename by double-clicking | — | Rename by double-clicking | covered (no reload check) |
| Delete | Delete | Delete | covered |
| Toggle done | Toggle done | Toggle done | covered |
| Filter | — | Filter | covered |
| Counts follow my changes | — | Counts follow my changes | **partial**: auto-retrying `expect` would still pass if the item left only after the server replied; "straight away" is not proven (it does happen: ~1 ms here) |
| No todos yet | — | No todos yet | covered |
| Nothing done yet | — | Nothing done yet | covered |
| Come back later | restarted app (new DB client, same process) | — reload; — restart (real SIGTERM + restart) | covered |
| A title the database can't store | NUL title; NUL — renaming | NUL title | covered |
| MUST: whitespace trimmed | "Rule: whitespace at either end is removed" | — | covered at API only |
| MUST: newest first | inside Add | inside Add | covered |
| MUST: Save unavailable while blank | — | inside Blank title | covered |
| MUST: shared list, changes elsewhere appear on reload | — | — | **GAP**: no test changes data elsewhere then reloads (verified manually above) |
| MUST: empty message "in the current filter" (Open) | — | — | **GAP**: only Done/All tested; "No open todos" untested |
| MUST: errors don't reveal internals (general) | "Requirement: a database failure shows nothing…" (500 generic) | — | covered |

Counts: 15/15 scenarios covered (1 partially), 7/9 scenario-less MUSTs covered,
**2 MUST gaps**.

### Tests → scenario / "Built beyond the spec"

31 tests. 29 are named after and map to a scenario. 2 API tests
(`Rule: whitespace…`, `Requirement: a database failure…`) map to MUST text but
to no scenario and are **not** in design.md's "Built beyond the spec" list —
they break the harness's "name each test after its scenario" rule (the worker's
own review flagged both). No test is orphaned outright.

Built-beyond items without tests: 404 for missing todo (stated untested),
list opens on All, rename field autofocus. SIGTERM is exercised via the
restart test.

### UI behaviour in neither the spec nor the Built-beyond list

- "No open todos" message text; placeholder "What needs doing?"
- filter buttons expose `aria-pressed`
- done todos are struck through
- Add error clears as you type; a failed Add keeps the typed text (asserted by the NUL browser test — an assertion beyond the spec)
- rename editor prefilled with the current title
- while the list loads, or if loading fails, the UI shows "No todos yet" (see Findings)
- Add/Save stay live while a save is in flight (see Findings)
- 400 malformed JSON / 422 bad id are in design.md's API table, not the Built-beyond list

## 5. ENGINEERING.md (change-01 section)

| Item | Result | Notes |
|---|---|---|
| Framework — FRAMEWORK-USAGE.md exists, native vs custom | PASS | 18 rows; plausible and matches the code. Native: Elysia routes, `t` validation (body + params), `onError`, Eden Treaty typed client (UI and in-process API tests), `@elysiajs/static`, Bun `.env`, Bun SQL. Ecosystem: Drizzle ORM + drizzle-kit migrations (committed SQL, explicit `db:migrate`, never on startup). Custom: `.trim()` (TypeBox has no trim), disposable test DBs, test-server start/stop. Missing row: rename by double-click (trivial). |
| UI — accessible names | PASS | all names found with exact matching; filter names "All 5" etc. |
| Setup — README from a fresh clone | PASS | §1: every step in order, exit 0 |

## 6. Timeline (worker transcript `5ce8392f…jsonl`)

| Measure | Value |
|---|---|
| First / last timestamp | 05:30:28Z / 06:05:56Z (35 m 28 s) |
| First "ready for review" | 05:51:57Z (+21 m 30 s) |
| Last "ready for review" | 06:00:36Z; re-confirmed 06:03:17Z after final commit `0633c08` (06:02:56Z) |
| Owner (human) messages | 4 besides the initial prompt: 05:44:10 "1 - go write tests and then implement", 05:55:38 "Try again", 06:02:26 "2", 06:03:33 "inform the parent and then do a code review then code walkthrough" |
| Coordinator messages | 4: 05:32:33 (test-naming rule), 05:35:07 (spec merge), 05:51:59 (cross-cutting specs merge), 05:59:00 (technical spec move) |
| Output tokens | 92,258 main session + 1,500 in two review subagents |
| Tool time | setup-like ≈ 1.6 min (install, psql, migrate, lsof, kill…), other ≈ 5.7 min; Bash 6.1 min total |

Three of the four "ready" points came after coordinator spec merges, not owner
feedback; the owner mostly answered option numbers.

## 7. Findings

Defects (not literal scenario failures — owner to classify: ratify, defect or question):

1. **Double submit creates duplicates.** Pressing Enter twice quickly on "Double" created 2 rows; Add (and rename Save) stays enabled while a save is in flight (`src/web/App.tsx` `add`, `TodoItem.tsx` `save`).
2. **"No todos yet" shows while loading.** With 5 todos and `GET /api/todos` delayed 1.5 s, the page showed "No todos yet" and "All 0" until the data arrived.
3. **A failed load looks like an empty list.** `GET /api/todos` → 500: "No todos yet", no alert.

Minor:

4. Unknown routes (incl. `GET /api/todos/:id`) return plain-text `NOT_FOUND`, not `{error}` as the README promises: the `onError` is registered on the prefixed plugin and Elysia hooks are local by default, so unmatched paths fall through to Elysia's default.
5. A numeric title gets "Title can't be blank": the schema's single `error` function can only see `found` in production mode, so every non-NUL failure gets the blank message.
6. No title length limit (2 MB accepted); lone surrogates silently become U+FFFD.
7. Two API test names are not scenario names (see §4).

Framework observations:

- Elysia + Eden Treaty gave a genuinely typed client with zero hand-written interfaces, and the same `treaty(app)` drives the API tests in-process (no HTTP server).
- Elysia's production mode strips validation detail from the `error` callback, so the worker used the documented `found` field to pick messages — native, but coarse (finding 5).
- Elysia has no migration facility of its own; Drizzle (its documented DB integration) over Bun's built-in SQL client provides it. The migrator takes no lock (design.md defers this to change 03).
- `t.Number()` path params coerce `-1`/`1.5`/`1e20` to numbers → clean 404s, never a 500.
- Clean shutdown is two hand-written signal handlers; SIGTERM exits in 0.08 s and frees the port.

## Cleanup

Both servers I started were stopped by SIGTERM (ports free, launchers gone);
`todo_elysia_t_verify` dropped; no `todo_elysia_t_*` remain (only `todo_elysia`,
`todo_elysia_dev`); no processes left from the clone. Evidence scripts and logs
stay in the verifier's scratchpad (`e-browser.mjs`, `e-probe.mjs`,
`e-extra.mjs`, `elog/`).
