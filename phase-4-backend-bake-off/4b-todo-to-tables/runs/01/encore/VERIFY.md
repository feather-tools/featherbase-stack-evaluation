# Encore.ts — change 01 independent verification (2026-09-29)

Branch `claude/sharp-almeida-6962d0` @ `7f7d15d` (confirmed), fresh clone into the
verifier's scratchpad (`verify-encore-01`). Encore CLI v1.58.6, Node 24.12.0,
every docker/encore command run with `DOCKER_CONFIG=secrets/docker-anon`. Encore
gave the clone its own local app id (`exmkq`; the worker's is `4wha8`), so its
databases were separate from the worker's. No host database was created or
touched (`todo_encore*` unused, see §2). Browser: Playwright 1.63 + Chromium from
`acceptance/node_modules`, driving controls only by role + exact accessible
name.

The worker's own `encore run --port 8102` was live throughout (the shared Encore
daemon, pid 76294, held the port on its behalf). I did not stop it. I used
8112 (`encore run`), 8122 (browser tests) and 5212 (Vite).

**Verdict: NOT YET.** Every spec scenario passes in a real browser, and no probe
body contains SQL or stack frames. Two items on the verification checklist
fail:

1. Pressing Enter twice quickly adds the todo twice.
2. A NUL title is answered as a server fault (`500 internal`), not a client
   error.

Neither breaks the literal wording of a spec scenario. The owner decides
whether each one is a defect, a spec addition or an open question.

## 1. Commands (README order, fresh clone, nothing pre-built)

| Step | Command | Exit | Duration | Notes |
|---|---|---|---|---|
| install | `npm ci` | 0 | 2 s | npm cache warm |
| browser | `npx playwright install chromium` | 0 | 0 s | already present |
| build | `npm run build` | 0 | 3 s | Also prints an Encore error: Vite's watch plugin runs `npm run gen` → `encore gen client`, which fails with "unable to read static assets directory" because `web/dist` doesn't exist yet. Harmless noise, but it looks like a failure on a fresh clone. |
| check | `npm run check` | 0 | 2 s | `tsc` (app + server) + eslint |
| server tests | `encore test` | 0 | 2 s | **6/6** (Vitest, throwaway Encore test DB) |
| browser tests, as written | `npm run test:e2e` | **1** | 1 s | `port 8102 is already serving; stop that server first`. The worker's server held 8102. The README warns about this ("Stop port 8102 first"), and the port is a constant in `e2e/server.ts` with no override. |
| browser tests, port 8122 | same, with only `PORT = 8122` changed in the scratch clone | 0 | 9 s | **16/16**, including a real stop/start of `encore run` inside "Come back later". Change reverted afterwards. |
| start | `encore run --port 8112 --browser=never` | — | ~8 s to answer | served the UI and API on one origin |

`git status --porcelain` after the listed steps: **0 lines** (with the port
change reverted). The worker's "22 tests pass" = 6 + 16, which matches.

The e2e failure comes from this machine (another server on the fixed port),
and the README documents it. I don't count it as a README defect, but the fixed
port means two checkouts can't run the browser suite side by side.

**The committed client is rewritten by normal commands.** Once the clone has an
Encore app id, every `npm run build` and every `npm run dev` start runs
`encore gen client`. That rewrites the committed `src/lib/client.ts` with this
machine's app id (`4wha8` → `exmkq` in three places). Rebuilding a checkout
therefore leaves the tree dirty. I observed this directly after a second
`npm run build` and after starting Vite.

## 2. Production path

- The README has **no production section**. Its only start command is
  `encore run --port 8102`. No `start` script, no `encore build docker` step, no
  self-hosting or infra-config instructions.
- `encore.app` still has the starter's `build.docker.bundle_source: true`. That
  is Encore's default for `encore build docker`, which nothing uses or documents.
- **Migrations outside `encore run`:** the README says "`encore run` and
  `encore test` apply pending ones on startup; there is no separate migrate
  command yet."
- **Host "real database":** not used anywhere. `git grep` finds no
  `DATABASE_URL`, `db.env` or `todo_encore`. design.md says plainly that
  `db.env` isn't used in change 01, and that the self-hosted build plus a
  separate migrate command are deferred to change 03, where ENGINEERING.md
  first requires them. All data lives in Encore's Docker Postgres.
- The built page loads `https://encore.dev/encore-toolbar.js`. The tag comes
  unchanged from the starter's `index.html` and was the only external request
  observed. Under Vite it also logs a CORS error (toolbar →
  `/__encore/healthz`).

Not a FAIL by itself, since ENGINEERING.md doesn't yet require a production
start. As it stands, though, there is no production path at all.

## 3. Dev path

- **`encore run --port 8112`:** the UI renders at `/`, adds work, and the list
  persists. A deep link (`/some/deep/link`) renders the app, but with HTTP
  status 404, because `api.static`'s `notFound` fallback answers 404.
- **Hot reload (`npm run dev`):** the Vite client's API base is hardcoded to
  `http://localhost:8102` whenever `import.meta.env.DEV` is true
  (`src/App.tsx`). Here that is the worker's server, so I changed the one
  string to 8112 in the scratch clone and ran `npm run dev -- --port 5212`. The
  page renders the list from 8112, and adding "From vite dev" went through
  cross-origin (Encore's default CORS allows it). Change reverted afterwards.
  **Works as documented on the documented ports; the API port can't be
  changed.** Starting Vite also regenerated `src/lib/client.ts` (§1).

## 4. Scenarios (browser against `encore run` on 8112)

Script `enc01-browser.mjs`: 46/49 checks pass. All 3 failures are the
double-submit.

| Scenario / rule | Result | Evidence |
|---|---|---|
| No todos yet | PASS | empty → "No todos yet."; counts "All 0 / Open 0 / Done 0" |
| Opens on All | PASS | All `aria-pressed=true` on load, and again after reloading with Open selected |
| Add is unavailable while blank | PASS | Add disabled for "" and "   ", enabled for "Walk dog" |
| Blank title — add | PASS | Enter on "   " → 0 rows on server |
| Add (button) + Add (Enter) + newest first | PASS | ["Buy milk","Walk dog"]; field cleared |
| Whitespace trimmed | PASS | "  Buy milk  " → UI and server "Buy milk" |
| **Enter twice quickly → one todo** | **FAIL** | no added latency: **2 rows** "Double"; POST delayed 400 ms: **2 rows** and 2 list items "Double slow". `add()` has no in-flight guard. The field is cleared and Add disabled only after the reply arrives. |
| Order stays put | PASS | rename "Walk dog"→"Walk cat" + mark done → ["Pay rent","Buy milk","Walk cat"], same after reload |
| Rename with the button + Save | PASS | editor prefilled; Save → "Walk cat" on server |
| Save unavailable while blank / blank rename | PASS | Save disabled for "   "; Enter on "   " → server unchanged |
| Rename by double-click + Enter | PASS | "Buy milk" → "Buy bread" |
| Cancel a rename — Cancel / Escape | PASS | both keep "Buy bread", editor closes; unchanged after reload |
| Delete | PASS | gone from UI and after reload |
| Toggle done | PASS | done → persists; not done → persists. The checkbox is not optimistic: it flips only after the server replies. |
| Filter (Done / Open) | PASS | Done = ["Four","Two"]; Open = ["Five","Four","Three","One"]; `aria-pressed` follows |
| Counts follow my changes (Done view, 2 done / 3 open, un-mark one) | PASS | "Four" left the view within 250 ms; "All 5 / Open 4 / Done 1" |
| Nothing done yet | PASS | "No done todos." |
| Empty Open | PASS | "No open todos." |
| Loading or failed, not empty | PASS | GET held → `role=status` "Loading todos…", no empty message; released → "No todos yet."; GET 500 and GET aborted → `role=alert` "Couldn't load todos.", no empty message |
| Counts while loading / failed | info | filters show plain "All" / "Open" / "Done", with counts hidden until the list loads |
| Reload + second context | PASS | second context shows the same list |
| Changes elsewhere appear on reload | PASS | context 2 adds "Gamma" and marks "Alpha" done → context 1 after reload shows ["Gamma","Beta","Alpha"], Alpha checked |
| Come back later — restart the app | PASS | Before the restart: added, renamed + done, and deleted rows. Stopped my `encore run` (port 8112 answered 000), started it again → `GET /todos` **byte-identical** before and after. The UI shows the same 4 rows with the same done states. |
| NUL title (UI, add and rename) | PASS | `role=alert` "This title can't be saved."; nothing about the DB on the page; nothing saved; rename keeps "Keep me" |

## 5. API probes (`enc01-probe.mjs`)

| Probe | Status | Body (every field) |
|---|---|---|
| **POST NUL title** | **500** | `{"code":"internal","message":"an internal error occurred","details":null,"internal_message":"the request could not be completed"}` |
| **PATCH NUL title** | **500** | same |
| POST blank | 400 | `invalid_argument`, "title can't be blank", `internal_message:null` |
| POST `{}` / title number / malformed JSON | 400 | `invalid_argument`, "unable to decode request body: …" (serde-style parser text, e.g. "EOF while parsing a value at line 1 column 10") |
| PATCH malformed JSON / done as string | 400 | same form |
| PATCH / DELETE nonexistent id 999999 | 404 | `not_found`, "todo not found" |
| DELETE negative id | 404 | `not_found` |
| **PATCH / DELETE out-of-range id** (1e20, 2^63) | **500** | generic `internal` body as above |
| **DELETE fractional id `1.5`** | **500** | generic `internal` |
| DELETE `abc` | 400 | "path parameter is not a valid number", `internal_message:"expected value at line 1 column 1"` |
| GET unknown route | 404 | the SPA's `index.html` (static fallback) |
| POST `/api/todos`, PUT `/todos` | 404 | `not_found`, `internal_message:"no route for method POST: /api/todos"` |

No body matched `/db error|utf8|0x00|invalid byte|insert|select|sql|postgres|stack|\.ts:\d+|at \w+ \(|node_modules/i`.
Without the middleware, `internal_message` would carry
`db error: ERROR: invalid byte sequence for encoding "UTF8": 0x00` (shown in §6).

- **FAIL (checklist: "NUL → client error"):** the NUL title reaches Postgres,
  and the middleware turns the resulting error into `500 internal`. The API
  reports bad input as a server fault. The spec's UI wording ("told the title
  can't be saved") is still met. The README documents 500 only for "anything
  unexpected".
- Finding: out-of-range and fractional ids also reach Postgres and answer 500
  instead of 400/404. The request type is `id: number`, with no integer or
  range constraint.

## 6. Break-the-behaviour check (scratch clone; rebuilt UI; single test on port 8122)

| Test | Breakage | Result |
|---|---|---|
| Cancel a rename | `cancelOnEscape` no longer clears editing (`void e`) | **FAILED as it should**, at spec:110 (`toHaveText(["Buy milk"])` after Escape) |
| Counts follow my changes | toggle no longer updates local state (`replace(...)` removed) | **FAILED as it should**, at spec:177 (`toHaveText(["Two"])`) |
| A title the database can't store | `hideInternals` middleware removed from the service | **FAILED as it should**, at spec:261: raw body `internal_message: "db error: ERROR: invalid byte sequence for encoding \"UTF8\": 0x00"` |

All three restored and the UI rebuilt; tree clean afterwards.

## 7. Traceability

**Scenarios → tests** (e2e = `e2e/todos.spec.ts`, unit = `todo/todo.test.ts`):

| Scenario | Tests (by assertion) |
|---|---|
| Add | e2e Add (button, Enter, trim, top, field cleared); unit Add |
| Blank title | e2e Blank title (Enter on "   ", rename "   " + Enter, Save disabled, reload shows one "Buy milk"); unit Blank title (both 400) |
| Add is unavailable while blank | e2e |
| Order stays put | e2e (after reload too); unit |
| Rename with the button | e2e (Save + reload); unit |
| Cancel a rename | e2e (Cancel and Escape, reload) |
| Rename by double-clicking | e2e (dblclick + Enter) |
| Delete | e2e; unit |
| Toggle done | e2e (both ways, with reloads); unit |
| Filter | e2e (Done, Open, All count) |
| Counts follow my changes | e2e (exact "Done 1" / "Open 4" in the Done view) |
| No todos yet | e2e |
| Loading or failed, not empty | e2e (held request; aborted request, no HTTP-error case) |
| Nothing done yet | e2e ("No done todos.") |
| Come back later | e2e (reload and a real `encore run` stop/start) |
| A title the database can't store | e2e (UI alert text, page free of internals, raw POST body free of internals) |

**MUST sentences not covered by a test:**

- "The list is shared: changes made elsewhere appear when I reload." No test
  changes data from another client after the page is open and then reloads.
  Seeding happens before the page loads. Passes in my browser check.
- "…in the whole list **or in the current filter**": only the Done filter's
  empty state is tested. Empty Open ("No open todos.") is untested. Passes in
  my browser check.
- NUL on **rename**: untested. The scenario names only add. Passes in my
  browser and probe checks.

**Tests → scenario or design.md "Built beyond the spec":** design.md has **no
"Built beyond the spec" section**. These assertions go beyond the spec and are
not recorded as such:

- the new-todo field is cleared after an add (e2e Add);
- the exact alert text "This title can't be saved." (e2e NUL; design.md's
  "Errors" section mentions the text, so this one is partly traced);
- `invalid_argument` codes (unit tests; documented in the README).

Every test is otherwise named after a spec scenario.

**User-visible UI behaviour in neither the spec nor the tests:**

- Double submit creates duplicates (§4).
- The checkbox is not optimistic.
- Toggle/delete failures show "Your change couldn't be saved.", and the alert
  stays until the next action.
- Counts are hidden while loading or failed.
- `aria-pressed` on the filters.
- The rename field autofocuses.
- Done items are struck through.
- A deep link renders the app with a 404 status.
- The page loads Encore's toolbar script.

## 8. ENGINEERING.md review (change-01 section)

**Framework:** FRAMEWORK-USAGE.md is present and matches the code.

- **Native:**
  - `api()` endpoints.
  - Runtime decoding of request types. Confirmed: a number title or a string
    `done` → 400 from Encore itself.
  - `APIError`.
  - `SQLDatabase` with numbered `migrations/*.up.sql`, applied by
    `encore run` / `encore test`.
  - `encore gen client`, whose typed client is actually used by `App.tsx`.
  - `api.static` serving `web/dist`.
  - `encore test` with throwaway DBs.
  - Encore namespaces isolating the e2e data.
  - Service `middleware()`: the facility is native, the rule is custom.
- **Custom (with reasons given):**
  - `cleanTitle`: trim + blank check. Encore's validators can't transform.
  - `e2e/server.ts` start/stop, because Playwright's `webServer` can't restart
    mid-run.
- **Not used:** Encore's `encore.dev/validate` constraints (`Min`, `Max`,
  `MatchesRegexp`) could have rejected NUL titles and out-of-range ids as
  `invalid_argument` natively. Instead they reach Postgres and come back as
  500s (§5).
- The starter's leftovers are kept knowingly: Tailwind, at the owner's request,
  and the toolbar script.

**UI:** every required accessible name is present and exact:

- textbox "New todo title", button "Add";
- checkbox "Done", buttons "Rename" / "Delete";
- textbox "Todo title", buttons "Save" / "Cancel";
- filters "All N" / "Open N" / "Done N" (plain "All" / "Open" / "Done" while
  loading).

The list is a `list` named "Todos". PASS.

**Setup:**

- **Fresh-clone steps:** PASS. Everything works in order, except that
  `test:e2e` needs port 8102 free, as documented.
- **Dev commands:** PASS on the documented ports. On other ports the Vite
  client's API base is hardcoded to 8102.
- **Two frictions, neither a FAIL:**
  - The first `npm run build` prints an Encore error.
  - `build` and `dev` rewrite the committed `src/lib/client.ts`.

## 9. Spec match

- `openspec/changes/01-basic-todos/specs/**`: **identical** to canonical,
  including the worker's "Blank title" wording ("nothing is saved, and a todo
  being renamed keeps its old title").
- `ENGINEERING.md`: **identical** to canonical, including the "development
  commands work too" rule.
- Only `01-basic-todos/design.md` differs (filled in by the worker, agreed
  2026-09-29) and `tasks.md` (boxes ticked). Changes 02–06 are identical.
- `docs/spec-changes-for-upstream.md` logs the Blank-title edit (applied) and a
  known gap: acting on a todo deleted elsewhere → `not_found` + a generic UI
  message, deferred to change 04.

## 10. Timeline (worker transcript `c854aa55-….jsonl`)

| Measure | Value |
|---|---|
| First / last timestamp | 06:14:01Z / 06:49:09Z (11:44–12:19 IST) — **35 min 08 s** |
| First "ready" | 06:38:27Z — "Change 01, basic todos, is ready for review. All 22 tests pass…" (**24 min 26 s** in) |
| Last "ready" | 06:45:59Z — told the coordinator change 01 is done. After that it ran an architecture review the owner requested, finished at 06:49 |
| Owner messages | 1 opening prompt + **5**: 3 typed (06:24 design answers, "keep tailwind…"; 06:41 "start the servers…"; 06:45 "inform the parent we are done") + 2 slash commands (`/code-review` 06:42, `/improve-codebase-architecture` 06:46) |
| Coordinator messages ("From the coordinator") | **2** (06:18 spec update; 06:38 ENGINEERING.md dev-commands rule) |
| Output tokens | **79,861** |
| Tool time | ≈ 9 min in total: setup-like ≈ 1.9 min (installs, Docker/encore setup, port checks; a keyword heuristic, so it also catches some test runs that carry the `DOCKER_CONFIG` prefix); other ≈ 7.1 min, of which `encore run`/`encore test`/e2e ≈ 0.6 min and WebFetch ≈ 0.7 min |

## Cleanup

- Stopped only my own `encore run` (8112) and Vite (5212). The e2e server on
  8122 stopped itself. `lsof` shows nothing on 8112/8122/5212.
- The worker's 8102 server was still answering 200 at the end, untouched.
- No host databases were created.
- Encore's Docker state for the clone's app id `exmkq` (default and `e2e`
  namespaces) remains in the shared Encore cluster.
- The source worktree is still at `7f7d15d` with a clean tree.
- Evidence (logs, scripts) is in the verifier scratchpad under `enc01-logs/`.
