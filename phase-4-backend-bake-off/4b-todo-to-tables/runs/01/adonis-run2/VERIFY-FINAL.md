# Adonis run 2 — change 01 final verification

Verified 2026-09-29 by an independent agent. The source is branch `claude/nice-babbage-faaa15` at **`fb51339`** (confirmed), a fresh clone into the scratchpad, following the README section "The application (AdonisJS + React)". The app database was the throwaway `todo_adonis_t_final`, created for this check and dropped afterwards. `todo_adonis` and `todo_adonis_dev` were not touched.

The worker's own dev server was already listening on `localhost:8101`, from its worktree. It wasn't mine to stop, so the production build ran on **`PORT=8111`**. Nothing else differs from the README.

**Verdict: the delivery passes.** All 16 browser scenario checks pass against the production build. So do all 23 API probes, apart from out-of-range ids, which answer 500 (a deliberate choice, pinned by a test). The one thing that fails: **`npm test` run from a fresh clone in README order fails 1 of 39 tests.** The restart test needs a prior `npm run build`, and the README asks for `npm test` before it mentions building.

## A. Commands

| Step (README) | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 3 s | 0 vulnerabilities |
| `npx playwright install chromium` | 0 | 0 s | already installed |
| `cp .env.example .env && node ace generate:key` | 0 | <1 s | APP_KEY filled in place |
| fill the `DATABASE_URL=` line, create the database | — | — | `.env.example` ends without a trailing newline after `DATABASE_URL=`. Editing the line, as the README says, works; appending with `>>` would corrupt it |
| `npm run migrate` | 0 | 1 s | 2 migrations, schema classes generated |
| `npm run check` | 0 | 6 s | types, lint, 6/6 changes valid |
| `npm test` (fresh clone, before build) | **1** | 18 s | **38 passed, 1 failed (39)**: `Keep my todos / Come back later` → `POST /api/todos answered 403`. Failed again, identically, on 2 reruns |
| `npm run build` | 0 | 2 s | `build/` produced |
| `npm test` (after build) | 0 | 16 s | **39 passed (39)** |
| `cd build && npm ci --omit=dev` | 0 | 3 s | |
| `cp ../.env .env; export NODE_ENV=production; node ace migration:run --force` | 0 | <1 s | "Already up to date" |
| `node bin/server.js` (PORT=8111) | — | ready in 0.85 s | `started HTTP server on localhost:8111` |
| SIGTERM | — | exited in ~100 ms | port closed, restart clean (twice) |

**Root cause of the test failure.** The restart test spawns `bin/server.ts` in a child process with `NODE_ENV=test`, and no Vite dev server is running. `GET /` in that child answers 500 `Missing manifest file. Make sure to first create a build`, because `public/assets/.vite/manifest.json` is missing. So no session or XSRF cookie is issued, and the first `POST` gets 403 CSRF. I reproduced this by hand. After `npm run build` creates `public/assets`, the test passes. The worker's "all 39 pass" held only in its own worktree, which already had a build.

## B. Browser scenarios (production build, Chromium, role + exact name)

Every control was found by its role and exact name: textbox "New todo title", button "Add", the list's listitems, checkbox "Done", buttons "Rename"/"Delete"/"Save"/"Cancel", and textbox "Todo title". The filters are **links**, named "All N", "Open N" and "Done N".

| Scenario | Result | Evidence |
|---|---|---|
| Add | PASS | "Walk the dog" then "Buy milk" via Add → `["Buy milk","Walk the dog"]` |
| Add by Enter | PASS | Enter in "New todo title" added it; the field cleared |
| Trimming | PASS | `"   Buy milk   "` stored and shown as `"Buy milk"`; rename with `"  Buy cheese  "` → `"Buy cheese"` |
| Add is unavailable while blank | PASS | Add disabled for `""` and `"     "`; Enter on spaces saved nothing (API all=0); enabled after typing |
| Blank title (add and rename) | PASS | Rename to spaces via Save and via Enter kept "Buy milk" (API); the editor stays open with "Title can't be blank"; Cancel restores it |
| Order stays put | PASS | `[C,B,A]` → rename bottom + mark middle done → `[C third, B second, A renamed]`, also after a reload |
| Rename with the button | PASS | Rename + Save → "Buy bread"; Rename + Enter also saves |
| Cancel a rename | PASS | Cancel and Escape both leave "Buy milk" (UI and API) |
| Rename by double-clicking | PASS | Double-clicking the title opens "Todo title" pre-filled; Save → "Buy bread" |
| Delete | PASS | "Buy bread" gone, also after a reload |
| Toggle done | PASS | check → API done=true, still checked after reload; uncheck → false, still unchecked after reload |
| Filter | PASS | Done → `[d2,d1]`, Open → `[o2,o1]`, All → 4; names `All 4 / Open 2 / Done 2` |
| Counts follow my changes | PASS | In the Done view (Done 2 / Open 3), unchecking one removed it at once, without a reload → Done 1 / Open 4 / All 5 |
| Empty list / Nothing done yet | PASS | "No todos yet." (no list rendered); "No done todos."; "No open todos." |
| Markup shown literally | PASS | A title with `<b>`, `<img onerror>` and `<script>` renders as exact text; no elements created, no script ran |
| Come back later | PASS | After add, rename, delete and complete: the list is identical after a reload, in a second browser context, and after a SIGTERM and restart of the production server. The API JSON is byte-identical, timestamps included |

## C. Probes (production, NODE_ENV=production, cookie + `X-XSRF-TOKEN` as the README says)

Every response body was scanned for SQL text, table names, stack frames, `node:internal`, `*.ts:N` and `DatabaseError`. **No leak in any body.**

| Probe | Status | Body (abridged) |
|---|---|---|
| POST title with NUL | 422 | `Title contains a character that can't be saved` |
| PATCH title with NUL | 422 | same |
| PATCH id 99999999999 | **500** | `{"errors":[{"message":"Internal server error"}]}` |
| DELETE id 99999999999 | **500** | same |
| PATCH id 2147483648 (int max + 1) | **500** | same |
| PATCH id `abc` / `-1` / `1.5` | 404 | `E_ROUTE_NOT_FOUND` (the route matcher rejects them) |
| POST / PATCH malformed JSON | 400 | the JSON parser's message, e.g. `Expected ',' or '}' … position 13` |
| POST title 42 / missing / blank | 422 | `Title must be text` / `Title can't be blank` |
| PATCH done "yes" / blank title | 422 | `Done must be true or false` / `Title can't be blank` |
| GET filter=bogus | 422 | `Filter must be one of: all,open,done` |
| POST without CSRF | 403 | `E_BAD_CSRF_TOKEN` |
| POST 1 MB title | 201 | accepted: titles have no length limit |
| GET /no-such-page, /login | 404 | the kit's HTML not-found page |
| GET /api/no-such | 404 | `E_ROUTE_NOT_FOUND` |
| DELETE twice | 204 then 404 | `E_ROW_NOT_FOUND` |

An id beyond the integer range reaches Postgres (`pg_strtoint32_safe`, 22003). It answers a generic 500, and the SQL goes only to the server log. That is deliberate: the API test "Error responses never expose internals: a server error…" uses exactly this input to force a 500, and pins it. The README documents `404` for "no such todo", and a client-chosen id is a client error, so this is a questionable choice pinned by a test.

## D. Two-way traceability (judged by assertions)

Tests: 19 API (`tests/functional/todos_api.spec.ts`), 19 browser (`tests/browser/todos.spec.ts`) and 1 restart (`tests/functional/restart.spec.ts`), 39 in all.

### Spec → tests

| Scenario / MUST sentence | API | Browser | Other |
|---|---|---|---|
| Add | "Add: …top of my list" | "Add: …top of my list" | |
| (MUST) Enter adds | — | "Add a todo: pressing Enter…" | |
| (MUST) trim spaces at either end | "Add a todo: spaces … removed" (add only) | — | |
| Blank title (add) | "Blank title: adding … saves nothing" | "Add is unavailable while blank" (Enter on spaces → no list) | |
| Blank title (rename) | "Blank title: renaming … keeps the old title" | "Blank title: renaming … keeps the old title" (+ reload) | |
| Add is unavailable while blank | — | "Add is unavailable while blank" | |
| Order stays put | "Order stays put" | "Order stays put" | |
| Rename with the button (Save) | "Rename a todo: …Buy bread" | "Rename with the button" | |
| (MUST) Enter saves a rename | — | "Rename a todo: pressing Enter saves" | |
| Cancel a rename (Cancel / Escape) | — | "…choosing Cancel…" (+ reload), "…pressing Escape…" | |
| Rename by double-clicking | — | "Rename by double-clicking" | |
| Delete | "Delete" | "Delete" | |
| Toggle done | "Toggle done" | "Toggle done" | |
| Filter (Done; MUST all/open/done) | "Filter" (done, open, all) | "Filter: Done", "Filter: Open", "Filter: All" | |
| Counts follow my changes | "Counts follow my changes" | "Counts follow my changes" (leaves view, Done 1, Open 4) | |
| (MUST) empty whole list | — | "Show an empty list clearly" | |
| Nothing done yet | — | "Nothing done yet" | |
| Come back later — reload | — | "Come back later: after a reload" | |
| Come back later — restart | — | — | restart.spec (via HTTP, not UI; needs a prior build) |

**Result: 15/15 scenarios covered, plus 4 standalone MUST sentences.** Gaps, all minor:
1. Trimming on **rename** is not asserted by any test (the validator shares the rule).
2. The empty message for the **Open** filter is untested ("in the current filter" is covered only for Done).
3. The restart path is proven only through the API, and only after a build (see A).

### Tests → spec or "Built beyond the spec"

- **Mapped to a scenario or MUST sentence: 30** (API 10, browser 19, restart 1).
- **Mapped to "Built beyond the spec": 7**, all API: missing title, CSRF, malformed JSON, 404 on rename, 404 on delete, non-boolean done, unknown filter. The page's unknown-filter fallback is listed in that table too.
- **Neither: 2.** Both trace to ENGINEERING.md ("Error responses never expose internal details"), which is not in the spec or the "Built beyond the spec" list:
  - "Error responses never expose internals: a title containing a NUL character is a client error"
  - "Error responses never expose internals: a server error answers with a generic message only". This test pins the out-of-range-id 500.

### Visible behaviour in `inertia/` that is neither in the spec nor in "Built beyond the spec"

- A blank rename **keeps the editor open** with the typed text and "Title can't be blank". The spec only says nothing is saved.
- Server validation messages are shown inline under the new-todo field. The spec says nothing about this; the table lists only their aria wiring and clearing.
- A page-level `role="alert"` error ("Something went wrong. Try again." or the server message) appears for failed toggle, delete and rename.
- The active filter link carries `aria-current="page"`, and filter links preserve scroll.
- The page heading and document title read "Todos". The tab title is "Todos - AdonisJS" (the `VITE_APP_NAME` fallback). The header shows the kit logo.
- The theme choice persists in a cookie (`app_theme`, one year). The table lists only the toggle.
- The placeholder "What needs doing?".
- The kit's status pages: HTML not-found and server-error pages. `/login`, `/signup` and `/dashboard` answer 404 (the README mentions this).
- Double-click is ignored while a row is saving.

## E. Timeline (worker transcript `a12da69f-6f41-4a04-8dc1-2e3db2c6777e.jsonl`)

| | |
|---|---|
| First / last timestamp | 2026-09-28 10:52:53Z / 2026-09-29 05:40:16Z |
| Active spans | 09-28 10:52–10:56 (read and propose, then idle ~17 h); 09-29 03:47:25–05:40:16 (1 h 53 m) |
| "Ready" declarations | 04:57:10 (change 01 ready for review, 30 tests) · 05:07:28 (double-click ready to test) · 05:10:48 (sent to coordinator, `d446702`, 31 tests) · 05:37:16 (sent to coordinator, `efbdd66`, 33 tests) · 05:40:06 (sent to coordinator, `fb51339`, 39 tests) |
| Owner (human) messages | 21 typed. First is the launch prompt at 09-28 10:52:53; then 03:47, 03:49, 04:02, 04:07, 04:15, 04:30, 04:39, 04:49, 04:59, 04:59, 05:02, 05:03, 05:04, 05:04, 05:10, 05:11, 05:17, 05:19, 05:20, 05:30. Plus 2 `!` shell commands (04:58 ×2) and 2 slash commands (05:08 `/improve-codebase-architecture`, 05:22 `/code-review`). The 03:47 message is pasted spec-update text |
| Coordinator messages ("From the coordinator") | 2: 05:32:31, 05:37:30 |
| Output tokens | 219,015 (254 assistant messages) |

## Findings

1. **FAIL (README / test order):** from a fresh clone in README order, `npm test` fails the restart test with 403 (38/39). It needs `public/assets` from `npm run build`, and the README runs tests before building. Either the test or the README should account for this.
2. **Out-of-range id → 500** instead of 404/422 on PATCH and DELETE. Bodies stay generic; the SQL goes only to the log. A test deliberately pins this as the way to trigger a server error, so the test currently enshrines the behaviour. That is the owner's call.
3. Two tests (the NUL and the 500 test) trace to ENGINEERING.md, not to the spec or the "Built beyond the spec" list.
4. Test gaps: trimming on rename; the Open-filter empty message; the restart path is covered only via the API.
5. Undeclared visible extras: the blank rename keeps the editor open with an error, inline and page-level error messages, `aria-current`, the tab title "Todos - AdonisJS", and the theme cookie.
6. There is no title length limit (a 1 MB title is accepted).
7. `.env.example` has no trailing newline after `DATABASE_URL=`. That is harmless for the documented edit, but risky for `>>` appends.
8. Filters are links, not buttons. That is fine under role + name, but worth knowing for a shared acceptance harness.
