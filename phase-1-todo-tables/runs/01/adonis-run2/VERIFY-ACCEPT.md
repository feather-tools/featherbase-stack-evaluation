# Adonis change 01 — acceptance re-check

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/nice-babbage-faaa15`, HEAD **d1ea8eb** (confirmed on the branch ref and in the clone)
- Fresh clone: `scratchpad/recheck-adonis-d1ea8eb`, nothing built beforehand
- Environment: Node v24.12.0, npm 11.6.2, PostgreSQL on localhost:5432, throwaway DB `todo_adonis_t_recheck` (dropped afterwards)
- Production server: OS-chosen port 51026, `lsof` confirmed the listener was the PID started here (85082, then 85845 after restart), bound to `[::1]`

**Verdict: ACCEPT.** No FAILs. Three minor observations are listed at the end.

## 1. README walk-through, in order

| # | README step | Command | Exit | Time |
|---|---|---|---|---|
| 1 | Install | `npm ci` | 0 | 5 s |
| 2 | Browser | `npx playwright install chromium` | 0 | 0 s (already installed) |
| 3 | Env + key | `cp .env.example .env`; `node ace generate:key` | 0 / 0 | 1 s |
| 4 | DATABASE_URL | filled the empty `DATABASE_URL=` line (throwaway DB); trailing newline added | — | — |
| 5 | Create DB | `create database todo_adonis_t_recheck` (psql with the admin URL, standing in for `createdb`) | 0 | 0 s |
| 6 | Migrate | `npm run migrate` | 0 | 1 s (1 migration, schema classes regenerated) |
| — | Check | `npm run check` (types, lint, `openspec validate --strict`) | 0 | 7 s (6/6 changes valid) |
| — | Test | `npm test` | 0 | 20 s — **45 passed (45)** |
| P1 | Build | `npm run build` | 0 | 3 s |
| P2 | Prod deps | `cd build && npm ci --omit=dev` | 0 | 2 s |
| P3 | Env | `cp ../.env .env`; `export NODE_ENV=production` | 0 | — |
| P4 | Migrate | `node ace migration:run --force` | 0 | 1 s ("Already up to date") |
| P5 | Start | `PORT=51026 node bin/server.js` | running | ready < 2 s, `GET /` 200 |

The `npm test` log contains one level-50 error with SQL and a stack trace. It comes from the test that deliberately renames the table to force a 500. It goes to the server log, not to a response body, which is what the spec requires.

## 2. API probes against the production server

CSRF handled as the README documents (cookie from `GET /`, decoded `XSRF-TOKEN` in `X-XSRF-TOKEN`). The README's own `curl` add command returned `201` verbatim.

| Probe | Request | Status | Body (abridged) |
|---|---|---|---|
| out-of-range id | `GET /api/todos/99999999999` | 404 | `E_ROUTE_NOT_FOUND` (no GET-by-id route exists; the README doesn't document one) |
| out-of-range id | `PATCH /api/todos/99999999999` | 404 | `Row not found`, `E_ROW_NOT_FOUND` |
| out-of-range id | `DELETE /api/todos/99999999999` | 404 | `Row not found`, `E_ROW_NOT_FOUND` |
| beyond bigint | `PATCH /api/todos/99999999999999999999999` | 404 | `E_ROW_NOT_FOUND` |
| id 0 / `abc` / `-1` | PATCH / PATCH / DELETE | 404 / 404 / 404 | row / route not found |
| NUL title on add | `POST {"title":"a\u0000b"}` | 422 | `Title contains a character that can't be saved`, rule `regex` |
| NUL title on rename | `PATCH {"title":"x\u0000"}` | 422 | same message |
| malformed JSON, add | `POST '{"title":'` | 400 | `Unexpected end of JSON input` |
| malformed JSON, rename | `PATCH '{bad'` | 400 | JSON parser message only |
| blank / missing title | `POST` | 422 / 422 | `Title can't be blank` |
| non-boolean done | `PATCH {"done":"yes"}` | 422 | `Done must be true or false` |
| unknown filter | `GET ?filter=zzz` | 422 | enum error |
| bad CSRF token | `POST` | 403 | `E_BAD_CSRF_TOKEN` |
| rename with spaces | `PATCH "  Probe B  "` | 200 | title `Probe B` |
| delete, then again | `DELETE` ×2 | 204, then 404 | — |
| `/signup` | `GET` | 404 | as README states |

No response body contained SQL or stack frames (regex scan of all bodies: 0 hits). Server logs had 0 level-50 entries during the probes.

(An earlier curl round got empty `400`s on every JSON request. That was a zsh quoting artifact in my own harness: the header went out with a leading space, which Node's HTTP parser rejects. It was re-run in Node `fetch`, and the README recipe run verbatim also works.)

## 3. Browser smoke (Playwright 1.63 Chromium, role + exact name)

| Step | Result |
|---|---|
| Add two (button "Add", then Enter in textbox "New todo title"); newest first | PASS |
| Double-click the title opens textbox "Todo title"; buttons "Save"/"Cancel" visible | PASS |
| Rename by double-click + Enter | PASS |
| "Rename" button, then Escape cancels; not persisted after reload | PASS |
| checkbox "Done" toggles | PASS |
| Filter links with counts: `All 3 / Open 2 / Done 1`; Open and Done show only their todos; URL `/?filter=open` | PASS |
| All done → Open shows "No open todos."; counts `All 3 / Open 0 / Done 3` | PASS |
| button "Delete" removes the row | PASS |
| SIGTERM → process exited; restart on the same port (new PID owns it) → `GET /api/todos` byte-identical before/after; page lists `["Smoke one","Buy milk"]`, counts `2/0/2` | PASS |
| Extra: NUL title typed into the page shows "Title contains a character that can't be saved", no SQL on page | PASS |

## 4. Traceability against the canonical spec

Test ids: **B** = `tests/browser/todos.spec.ts` (21), **A** = `tests/functional/todos_api.spec.ts` (21), **R** = `tests/functional/restart.spec.ts` (3). 45 total, matching the run.

### Scenarios → tests (judged by assertions)

| Spec | Scenario | Tests |
|---|---|---|
| basic-todos | Add | B "Add: Buy milk appears at the top"; A same |
| basic-todos | Blank title (add or rename) | A "Blank title: adding…saves nothing" (422 + count 0); A "Blank title: renaming…keeps the old title"; B "Blank title: renaming…" (editor stays, Cancel, reload → old title); B "Add is unavailable" (Enter with spaces adds nothing) |
| basic-todos | Add is unavailable while blank | B "Add is unavailable while blank" (disabled when empty and when spaces, enabled after typing) |
| basic-todos | Order stays put | B and A "Order stays put" |
| basic-todos | Rename with the button | B "Rename with the button"; A "Rename a todo: the list shows Buy bread" |
| basic-todos | Cancel a rename (Cancel or Escape) | B "Cancel a rename: pressing Escape"; B "…choosing Cancel" (+ reload) |
| basic-todos | Rename by double-clicking | B "Rename by double-clicking" |
| basic-todos | Delete | B and A "Delete" |
| basic-todos | Toggle done | B and A "Toggle done" |
| basic-todos | Filter | B "Filter: choosing Done"; A "Filter: Done shows only…" |
| basic-todos | Counts follow my changes | B "Counts follow my changes" (leaves view, Done 1, Open 4, All 5); A same (meta.counts) |
| basic-todos | Nothing done yet | B "Nothing done yet" ("No done todos.", no list) |
| basic-todos | Come back later (reload or restart) | B "Come back later: after a reload"; R "Come back later: after a restart" (separate process, SIGTERM, deepEqual) |
| technical | A title the database can't store | A "A title the database can't store" (422, message, no SQL words, nothing saved; rename too) |

**14 / 14 scenarios covered.**

### MUST sentences that no scenario covers → tests

| MUST sentence | Tests |
|---|---|
| Add by "choosing Add **or pressing Enter**" | B "Add a todo: pressing Enter…" |
| "spaces at either end are removed" | A "Add a todo: spaces…removed"; A "…when renaming too" |
| Rename: "Save **or Enter** saves" | B "Rename a todo: pressing Enter saves" |
| Filter: show all / only open (not just Done) | B "Filter: choosing Open"; B "Filter: choosing All" |
| Empty message "in the whole list or in the current filter" | B "an empty list says there are no todos"; B "choosing Open when every todo is done" |
| Technical: errors MUST NOT reveal internals (beyond the NUL case) | A "Errors don't reveal internals: a server error answers a generic message only" (asserts the exact generic 500 body) |

**6 / 6 uncovered MUST sentences covered.**

### Tests → scenario or design.md "Built beyond the spec"

All 45 tests map: 25 scenario tests (B 14, A 10, R 1), plus 9 MUST-sentence tests (B 6, A 3), plus 11 tests, each listed in a row of design.md "Built beyond the spec":
A "saves nothing when the title is missing"; A "rejects a request without a CSRF token"; A "answers malformed JSON with a 400"; A "answers 404 for a todo that does not exist" ×2 (rename, delete; one design row, "two API tests"); A "answers 404 for an id beyond the database integer range"; A "rejects a done value that is not true or false"; A "rejects an unknown filter"; B "every control has its plain accessible name"; R "stops within seconds, frees its port and starts on it again"; R "uses the database given in DATABASE_URL".

**Unmapped: none in either direction.** Coverage note: the NUL scenario's "I'm told" is asserted only at the API. I confirmed in the browser in §3 that the page shows the message.

## 5. Spec files vs canonical

| Compared | Result |
|---|---|
| `openspec/changes/01-basic-todos/specs/basic-todos/spec.md` | identical |
| `openspec/changes/01-basic-todos/specs/technical/spec.md` | identical |
| `ENGINEERING.md` | identical |
| rest of `openspec/` (excluding 01 design.md / tasks.md) | identical |
| extra file | `openspec/changes/01-basic-todos/specs/.DS_Store` is **tracked** in the branch (added in 7a57182), despite `.DS_Store` being in `.gitignore`. Content is not spec text. |

## Observations (not FAILs)

1. **`node ace generate:key` dirties the checkout.** After README step 3, `git status` shows `.env.example` modified: the command rewrites it and strips its trailing newline. It also leaves `.env` without a trailing newline, so anyone appending a line (e.g. `DATABASE_URL`) must add one first.
2. **Stray tracked `.DS_Store`** under `openspec/changes/01-basic-todos/specs/` (see §5). The canonical spec repo removed its own copy in 6099568.
3. **Malformed-JSON 400 echoes the JSON parser's message** (e.g. `Expected property name or '}' in JSON at position 1`). This is not an internal detail (no SQL, stack or paths), but it is parser wording rather than a product message.
