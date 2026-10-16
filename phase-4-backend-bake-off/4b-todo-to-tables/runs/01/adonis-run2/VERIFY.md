# Adonis run 2 — change 01 verification

Verified 2026-09-29 against branch `claude/nice-babbage-faaa15` at `ef7f480`, fresh clone.
Build gates (all passed, logs in `verify/`): `npm ci`, `npm run migrate`, `npm run check`,
`npm test` (31/31), `npm run build`, README production start (`build/`, `npm ci --omit=dev`,
`migration:run --force`, `NODE_ENV=production node bin/server.js`) on :8101 against an empty
throwaway database `todo_adonis_t_verify2`.

Browser checks: Playwright 1.63 Chromium, controls driven only by role + exact accessible name.

## Behaviour checks

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Add puts "Buy milk" at top | PASS | order after adds: Buy milk, Third, Second, First |
| 1 | Add unavailable while field empty | FAIL (vs brief) | `Add` is enabled when empty and with only spaces; clicking it sends the request, server 422, inline "Title can't be blank", nothing saved. The delivered spec (`openspec/changes/01-basic-todos`) does not contain this clause, so the worker was never asked for it |
| 2 | Blank add / blank rename saves nothing; trim | PASS | blank add: count stays 4; `"   Trim me   "` stored as `Trim me`; rename to spaces: "Second" kept after reload; padded rename trimmed |
| 3 | Order stays on rename / done of a lower item | PASS | list identical before/after rename of bottom item and marking "Second" done, also after reload |
| 4 | Rename via button and via double-click; Cancel saves nothing | PASS | dblclick opened `Todo title` editor, saved "Third via dblclick"; Cancel on "Buy milk" left it unchanged after reload |
| 5 | Delete removes only that todo | PASS | before 5 items, after 4, only "Trim me" gone, rest order unchanged |
| 6 | Done / not done via checkbox | PASS | checked=true after reload, unchecked=false after reload |
| 7 | Filters with counts; unmark in Done view | PASS | names "All 5" / "Open 3" / "Done 2"; Done view 2, Open view 3; unmarking "Second" in Done view removed it at once, names became "Open 4" / "Done 1" |
| 8 | Markup shown literally | PASS | title rendered as the literal string; `window.__p` undefined; no `li img` / `li b` |
| 9 | Reload | PASS | every step above re-checked after `page.reload()` |
| 9 | Second browser context | PASS | titles + done states identical in a fresh context |
| 9 | SIGTERM + restart of production server, same DB | PASS | `GET /api/todos` byte-identical before/after; browser list and done states identical; no reseed |

No page errors or dialogs during the browser run.

## API probes (README "HTTP operations", cookie + `X-XSRF-TOKEN`)

| Probe | Result |
|---|---|
| add `"  API todo  "` | 201, title trimmed |
| rename / done (PATCH) | 200 each, `updatedAt` bumped |
| list `?filter=done` | 200 with `meta.counts {all, open, done}` |
| delete | 204; list afterwards no longer has it |
| blank title add / rename | 422 `{"errors":[{"message":"Title can't be blank","rule":"required","field":"title"}]}` |
| missing id PATCH / DELETE | 404 `E_ROW_NOT_FOUND` |
| malformed JSON | 400 `Unexpected end of JSON input` |
| unknown filter | 422 enum error |
| non-numeric id | 404 `E_ROUTE_NOT_FOUND` |
| write without CSRF token | 403 `E_BAD_CSRF_TOKEN` |
| **NUL (`\u0000`) in title** | **500, body leaks the SQL**: `insert into "todos" (...) values ($1, $2, $3, $4) returning "id" - invalid byte sequence for encoding "UTF8": 0x00` — in `NODE_ENV=production` |

## Shutdown

SIGTERM to the production server: process exited in about 0.2 s and port 8101 was free
immediately. Restart came up cleanly with data intact.

## Timeline (worker transcript `a12da69f-….jsonl`)

- First timestamp 2026-09-28T10:52:53Z (opening prompt); worker read docs and replied with spec questions + design by 10:56:13Z. Idle until 2026-09-29T03:47:25Z.
- Last timestamp 2026-09-29T05:15:43Z (post-wrap-up architecture review / code walkthrough, outside the change).
- First "ready for review": **2026-09-29T04:57:10Z**. Round wrapped up (after the double-click rename addition): 05:11:02Z.
- Active wall time: ~3.5 min (Sep 28) + ~70 min 03:47→04:57 to first ready (~84 min to wrap-up).
- Owner messages (discussion time): 10:52:53 (opening prompt), 03:47:25 (merge spec update S6), 03:49:55 (starter-kit options), 04:02:12 (ordering / filters / DB questions), 04:07:22 (kit-evaluation CRUD recipe), 04:15:35 (decisions ok), 04:30:25 ("go with defaults, implement"), 04:39:37 "1", 04:49:02 "1", 04:58:09 + 04:58:27 (owner ran `.env` setup and `npm run migrate` himself; migrate failed on missing env), 04:59:12 "1", 04:59:56 "1", 05:02:20 (click to rename?), 05:03:31 (community standard?), 05:04:19, 05:04:58 (update spec + implement), 05:10:24 (wrap up), 05:11:46 "2".
- Output tokens: 170,727 (main transcript, deduplicated by message id; excludes subagents).
- Tool time: setup-like (npm ci/install, create-adonisjs, createdb, playwright install) ~2.4 min; other ~21.9 min.

## Findings

1. **Defect: NUL byte in a title → 500 that leaks the SQL statement and a Postgres error**, even with `NODE_ENV=production`. Validation doesn't reject control characters and the exception handler renders the raw DB error message for a 500.
2. **Brief vs delivered spec: `Add` is not disabled while empty.** Blank adds are still safely rejected (server 422 + inline message). The clause isn't in the spec the worker received, so this is a spec-coverage gap rather than a worker miss.
3. Everything else in the spec passes in the browser, across a second context and across a production SIGTERM/restart; SIGTERM shutdown is fast and clean.
4. Framework observations: AdonisJS's CSRF (shield) covers the JSON API too, so scripted writes need the session cookie + `X-XSRF-TOKEN`, as the README documents (403 `E_BAD_CSRF_TOKEN` otherwise). Kit: official `react` (Inertia) kit; the kit's `/signup` `/login` `/dashboard` are kept dormant (404) until change 02. Errors are consistently JSON (`errors[]` with `rule`/`field` or `code`). The owner hit a missing-env failure on `npm run migrate` during the session; following the README in the fresh clone here, migrate passed.
5. The server binds `localhost` → IPv6 `[::1]` only on this Mac; `127.0.0.1:8101` would not answer.
