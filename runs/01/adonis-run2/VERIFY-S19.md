# Adonis run 2 — S19 check ("Loading or failed, not empty")

Date: 2026-09-29. Repo `featherbase-stack-implementations/adonis`, branch
`claude/nice-babbage-faaa15`, HEAD `01a863d` (on top of `952452b` restore of
design/tasks and `ee55638` spec merge). Fresh clone in the session scratchpad
(`recheck-adonis-01a863d`); source repo not modified. Throwaway DB
`todo_adonis_t_s19` (dropped afterwards); `todo_adonis` / `todo_adonis_dev`
untouched.

**Verdict: ACCEPT.**

## 1. README in order, from a fresh clone

| Step | Result |
|---|---|
| `npm ci` | ok, 0 vulnerabilities |
| `npx playwright install chromium` | no-op (1.63 browsers cached) |
| `cp .env.example .env && node ace generate:key` | APP_KEY added |
| edit `DATABASE_URL=` line | → `todo_adonis_t_s19` |
| `npm run migrate` | ok, schema regenerated |
| `npm run check` | exit 0 (types, lint, 6/6 spec items valid) |
| `npm test` | exit 0, **Tests 51 passed (51)** |
| `git status --porcelain` | **0 lines** |
| Production: `npm run build`, `cd build`, `npm ci --omit=dev`, `cp ../.env .env`, `NODE_ENV=production node ace migration:run --force`, `node bin/server.js` | all ok; server on OS-picked PORT, `lsof` showed my PID listening on `[::1]` |

Test runs left no `todo_adonis_t_<time>_*` databases behind.

## 2. Scenario "Loading or failed, not empty" — real Chromium, production build

Script: scratchpad `s19-check.mjs` (Playwright 1.63 from `acceptance/node_modules`).

**(a) First load, DB unreachable** (second production server with
`DATABASE_URL` pointing at a non-existent database): `GET /` → HTTP **500**,
page shows "500 Something broke. The server hit an unexpected error…"; no
"No todos yet".

**(b) Held Inertia visit, switching All → Done** (route holds requests with
`X-Inertia` header for `?filter=done`), run with 0 todos and with 1 open todo:

- while held: `role="status"` "Loading…" shown; neither "No todos yet" nor
  "No done todos." present; URL still `/`; with 1 todo the old All list stays
  visible;
- after release: status gone, "No done todos." shown, URL `/?filter=done`.

**(c) Same visit aborted** (`route.abort('failed')`): during hold identical to
(b); after abort `role="alert"` "Couldn't load the list. Check your
connection and try again.", no empty message, URL stays `/` (previous list
kept on screen).

**Filter counts during (b)/(c):** unchanged previous values throughout —
"All 0 Open 0 Done 0" (empty DB) and "All 1 Open 1 Done 0" (one open todo) —
before, while held, and after release/abort. They are the last known counts,
not placeholders; they don't change because the data didn't. The active-filter
marker stays on "All" while the visit is pending.

## 3. design.md / tasks.md

- `openspec/changes/01-basic-todos/design.md`: 235 lines (not the 4-line
  placeholder of `ee55638`); sections Context, Starter kit, Framework
  facilities used, Decisions, Hand-rolled and why, Risks / Trade-offs,
  **Built beyond the spec** (28-row table mapping each extra to a later
  change or "polish").
- S19 explanation under Decisions: "Loading and failure are never shown as
  empty" — first load (list in page, server error page on failure), filter
  change and post-change refresh (`useListState` on Inertia router events
  `start/success/networkError/httpException/finish`), with test names and the
  cost ("Loading…" briefly after every change).
- `tasks.md`: 4 `[x]`, 0 `[ ]`.

## 4. Spec and ENGINEERING.md match canonical

- `diff -r openspec/changes/01-basic-todos/specs spec/openspec/changes/01-basic-todos/specs` → no differences.
- `diff ENGINEERING.md spec/ENGINEERING.md` → no differences.

## 5. Traceability quick pass

All 16 scenarios in `basic-todos` + `technical` have at least one test whose
assertions exercise them (browser, functional API, or process tests): Add,
Blank title, Add is unavailable while blank, Order stays put, Rename with the
button, Cancel a rename, Rename by double-clicking, Delete, Toggle done,
Filter, Counts follow my changes, No todos yet, **Loading or failed, not
empty** (3 browser tests: real DB failure via renamed table in the test
transaction → "Something broke." and no "No todos yet"; delayed Inertia visit
→ "Loading…" status, no empty messages, old list kept; aborted visit →
"Couldn't load the list." alert, no empty messages), Nothing done yet, Come
back later (reload + restart), A title the database can't store.

**Gaps: none.**

## Cleanup

Both production servers stopped (SIGTERM, ports freed), `todo_adonis_t_s19`
dropped, no `todo_adonis_t_*` left, no processes from the clone running.
