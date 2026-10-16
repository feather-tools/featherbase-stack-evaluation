# Adonis change 01: traceability audit

Audited: `featherbase-stack-implementations/adonis/.claude/worktrees/nice-babbage-faaa15` at commit `ef7f480` ("Log: rename-by-double-click spec change sent upstream"). Read-only audit, 2026-09-29.

Spec: the canonical `spec/openspec/changes/01-basic-todos/specs/basic-todos/spec.md`. It is newer than the branch's own copy. The branch copy does not have the sentence "The Add control is unavailable while the title field is blank" or the scenario **Add is unavailable while blank**.

Test files:
- `tests/functional/todos_api.spec.ts` (API, 17 tests)
- `tests/functional/restart.spec.ts` (restart, 1 test)
- `tests/browser/todos.spec.ts` (browser/Playwright, 13 tests)

## Summary

| | Count |
|---|---|
| Spec items (11 scenarios + 2 uncovered MUSTs) | 13 |
| COVERED | 11 |
| PARTIAL | 1 (All/Open filters in the UI) |
| MISSING | 1 (Add is unavailable while blank; the implementation contradicts it) |
| Engineering items | 5: 0 covered by tests, 3 partial, 2 not test-verifiable |
| Tests | 31: 22 mapped to spec, 9 UNSPECIFIED |

## 1. Spec → tests

| # | Spec item | Status | Test(s) (file › title) | Notes |
|---|---|---|---|---|
| S1 | Scenario: Add | COVERED | API › `adds "Buy milk" at the top of the list`; browser › `add: "Buy milk" appears at the top of my list` | Both check the order `['Buy milk','Walk the dog']`, which also covers "newest first". |
| S2 | Scenario: Blank title (add **or rename** to spaces: nothing saved, old title kept) | COVERED | API › `saves nothing when the title is only spaces`, `keeps the old title when renamed to only spaces`; browser › `blank title: nothing is added`, `blank rename keeps the editor open and the old title saved` | For add, the API checks that the saved count is 0. For rename, the API and browser (after a reload) check that the old title is kept. |
| S3 | Scenario: Add is unavailable while blank (empty/spaces → can't choose Add) | **MISSING** (and violated) | none | The Add button is disabled only while a save is running: `disabled={saving}`, `inertia/pages/todos/index.tsx:140`. The browser test `blank title: nothing is added` (`tests/browser/todos.spec.ts:74-82`) *clicks* Add with a title of spaces and expects the server error "Title can't be blank". That proves the opposite of this scenario. The branch's own spec copy does not have this scenario. |
| S4 | Scenario: Order stays put | COVERED | API › `renaming or marking done a todo lower in the list does not move it`; browser › `order stays put when I rename or mark done a todo lower in the list` | |
| S5 | Scenario: Rename with the button | COVERED | browser › `rename with the button: "Buy milk" to "Buy bread"`; API › `renames "Buy milk" to "Buy bread"` (API level) | |
| S6 | Scenario: Rename by double-clicking | COVERED | browser › `rename by double-clicking: "Buy milk" to "Buy bread"` | Also checks that the editor is pre-filled with the old title. |
| S7 | Scenario: Delete | COVERED | API › `deletes "Buy bread"`; browser › `delete "Buy bread"` | |
| S8 | Scenario: Toggle done | COVERED | API › `marks "Buy milk" done and not done again`; browser › `mark "Buy milk" done, and not done again` | The browser test checks the checkbox state and the Done count. It does not check the done styling (`todo--done`). |
| S9 | Scenario: Filter ("Done" shows only done) | COVERED | browser › `filter: choosing "Done" shows only the todos marked done`; API › `"Done" shows only the todos marked done; "Open" only the others` | |
| S10 | Scenario: Counts follow my changes | COVERED | browser › `counts follow my changes`; API › `counts follow my changes` | The browser test checks that the todo leaves the view straight away and that the counts become Done 1 / Open 4 / All 5. |
| S11 | Scenario: Come back later (reload **or restart**) | COVERED | browser › `come back later: the list is exactly as I left it after a reload`; restart › `come back later: the list is exactly as I left it after a restart` | Both tests add, rename, delete and complete todos. The restart test drives the changes through the API rather than the UI. |
| M1 | MUST (Add req.): spaces at either end are removed | COVERED | API › `removes spaces at either end of a title` | API only. No browser test. |
| M2 | MUST (Filter req.): show all todos, **only open ones**, or only done ones | PARTIAL | API › `"Done" shows only…; "Open" only the others` | The API checks the open/all lists. The browser never chooses the "Open" or "All" link. It only waits for their counts to appear. |

### Engineering items (ENGINEERING.md, "From the initial Todo application")

| # | Item | Status | Evidence | Notes |
|---|---|---|---|---|
| E1 | PostgreSQL, server-only access, parameterized access, render user text literally | PARTIAL | restart test (real Postgres, server process); all tests go through `/api` | Parameterized access (Lucid query builder) and literal rendering (React escaping) hold by construction. No test uses hostile input such as `<b>x</b>` or `'; drop`. |
| E2 | Reproducible install/build/check/test/start with locked deps; document HTTP ops and DB setup | Not test-verifiable | `package.json` scripts, `package-lock.json`, `README.md:25-146` (commands table, DB setup, API table, CSRF) | Documentation is present. |
| E3 | Credentials outside source and logs; startup never resets or reseeds | PARTIAL | restart test (data survives a real restart) | `.env` is gitignored and `DATABASE_URL` is declared secret (README:67). There is no test for logs. |
| E4 | Error responses never expose internals (SQL, stack traces) | PARTIAL | API 404/403/400 tests check the `{errors:[{message,code}]}` shape | No test checks that 5xx responses or DB errors hide SQL and stack traces. `app/exceptions/handler.ts:11` sets `debug = !app.inProduction`, so in development 5xx pages can show stack traces. |
| E5 | Keep the implementation specific to current needs | Not test-verifiable | | No generic framework code was found. |

## 2. Tests → spec

| # | File › test | Proves | Unspecified extras asserted |
|---|---|---|---|
| 1 | API › adds "Buy milk" at the top of the list | S1 | 201 status, response shape |
| 2 | API › removes spaces at either end of a title | M1 | |
| 3 | API › saves nothing when the title is only spaces | S2 | 422 status; wording "Title can't be blank" |
| 4 | API › saves nothing when the title is missing | **UNSPECIFIED** (API contract: missing field → 422) | |
| 5 | API › rejects a request without a CSRF token | **UNSPECIFIED** (CSRF, 403 `E_BAD_CSRF_TOKEN`) | |
| 6 | API › answers malformed JSON with a 400 and saves nothing | **UNSPECIFIED** (API contract) | |
| 7 | API › renames "Buy milk" to "Buy bread" | S5 (API level) | 200 status, response shape |
| 8 | API › keeps the old title when renamed to only spaces | S2 | 422 status; message wording |
| 9 | API › (Rename) answers 404 for a todo that does not exist | **UNSPECIFIED** (404 `E_ROW_NOT_FOUND`) | |
| 10 | API › deletes "Buy bread" | S7 | 204 status |
| 11 | API › (Delete) answers 404 for a todo that does not exist | **UNSPECIFIED** | |
| 12 | API › marks "Buy milk" done and not done again | S8 | |
| 13 | API › rejects a done value that is not true or false | **UNSPECIFIED** (strict boolean, 422) | |
| 14 | API › renaming or marking done a todo lower in the list does not move it | S4 | |
| 15 | API › "Done" shows only the todos marked done; "Open" only the others | S9, M2 | `?filter=` query parameter |
| 16 | API › counts follow my changes | S10 | `meta.counts` shape |
| 17 | API › rejects an unknown filter | **UNSPECIFIED** (422 on unknown filter) | |
| 18 | restart › come back later: … after a restart | S11 (restart), E3 (partial), E1 (partial) | |
| 19 | browser › add: "Buy milk" appears at the top of my list | S1 | |
| 20 | browser › add with Enter in the title field | **UNSPECIFIED** (keyboard: belongs to 05) | input clears after add |
| 21 | browser › blank title: nothing is added | S2 (add half) | **Conflicts with S3**: it clicks the Add button, which S3 says must be unavailable, and checks the wording "Title can't be blank" |
| 22 | browser › rename with the button | S5 | |
| 23 | browser › rename by double-clicking | S6 | editor pre-filled |
| 24 | browser › blank rename keeps the editor open and the old title saved | S2 (rename half) | editor stays open with the draft (04 "preserve draft input"); message wording; Cancel button (05) |
| 25 | browser › cancel a rename with Escape | **UNSPECIFIED** (belongs to 05, "Escape in a rename editor MUST cancel") | |
| 26 | browser › delete "Buy bread" | S7 | |
| 27 | browser › mark "Buy milk" done, and not done again | S8 | |
| 28 | browser › order stays put … | S4 | |
| 29 | browser › filter: choosing "Done" … | S9 | URL `?filter=done` |
| 30 | browser › counts follow my changes | S10 | |
| 31 | browser › come back later: … after a reload | S11 (reload) | |

## 3. Implemented but unspecified

| # | Behaviour | Where | Tested? | Later change |
|---|---|---|---|---|
| U1 | Escape in the rename editor cancels without saving | `inertia/pages/todos/index.tsx:263-265` | Yes: browser › cancel a rename with Escape | 05 (Complete actions with the keyboard) |
| U2 | Cancel button on the rename editor | `inertia/pages/todos/index.tsx:279-281` | Used only as a step in browser › blank rename…; no test checks cancel itself | 05 |
| U3 | Enter in the new-title field submits; the field clears after a successful add | `inertia/pages/todos/index.tsx:105,116` | Yes: browser › add with Enter | 05 |
| U4 | Rename editor takes focus when it opens | `inertia/pages/todos/index.tsx:258` (`autoFocus`) | No | 05 ("Opening rename MUST focus its title input") |
| U5 | Error wording "Title can't be blank" / "Title must be text" / "Done must be true or false" / "Filter must be one of…" | `app/validators/todo.ts:10-16` | Only "Title can't be blank" (API and browser) | 04 (Use valid titles) / 05 (Explain the current state) |
| U6 | Inline field errors with `aria-invalid` / `aria-describedby` | `inertia/pages/todos/index.tsx:131-138, 266-273` | Error text yes, ARIA attributes no | 05 (Invalid fields expose their state) |
| U7 | A blank rename keeps the editor open with the typed draft | `inertia/pages/todos/index.tsx:243-246` | Yes: browser › blank rename… | 04 ("Rejection MUST preserve draft input") |
| U8 | Page-level error alert (`role="alert"`) with network or generic wording ("Couldn't reach the server. Try again.") | `inertia/pages/todos/index.tsx:23-30, 72-76` | No | 04 (Recover without losing intent) / 05 |
| U9 | Add and Save disabled while saving; guard against double submission | `inertia/pages/todos/index.tsx:100,140,237,276` | No | 04 (repeated activation) / 05 (pending state) |
| U10 | Row controls disabled while busy; the checkbox shows the requested state while it saves (optimistic) | `inertia/pages/todos/index.tsx:149-190,197` | No | 05 (pending state) |
| U11 | Empty-state text "No todos yet." / "No open todos." / "No done todos." | `inertia/pages/todos/index.tsx:78-79` | No (the blank test only checks the list is absent) | none |
| U12 | Filter is kept in the URL (`?filter=`) so it survives reload or a shared link; an unknown value on the page falls back to All | `app/controllers/todos_page_controller.ts:10-12`; `inertia/pages/todos/index.tsx:62` | URL checked in browser › filter; fallback not tested | none |
| U13 | `aria-current="page"` on the active filter | `inertia/pages/todos/index.tsx:64` | No | 05 (accessible states) |
| U14 | Rename button tooltip "Rename (or double-click the title)" | `inertia/pages/todos/index.tsx:205` | No | none |
| U15 | Done styling (`todo todo--done`) | `inertia/pages/todos/index.tsx:179` | No (arguably part of S8 "shows as done") | none |
| U16 | Light/dark theme toggle, kept in an `app_theme` cookie | `inertia/components/theme_toggle.tsx:8-31`; `inertia/layouts/shared_list.tsx:17` | No | none (05 touches visual tokens only) |
| U17 | Starter-kit sign-up / login / dashboard routes are registered but answer 404 | `app/middleware/accounts_disabled_middleware.ts:10-13`; `start/routes.ts:24-43` | No | 02 (Users) |
| U18 | Public JSON API `/api/todos` (GET/POST/PATCH/DELETE) with status codes 201/204/400/403/404/422 and a `{errors:[{message,code}]}` error envelope | `start/routes.ts:48-55`; `app/controllers/todos_controller.ts:15-48`; `app/exceptions/handler.ts:33-53` | Yes: API tests 4-6, 9, 11, 13, 17 | 03 (Publish the application contract / Enforce input and output structure) |
| U19 | CSRF protection on mutations | framework config; `README.md:139` | Yes: API test 5 | none (03 contract, loosely) |
| U20 | Strict boolean `done`, enum-validated `filter` | `app/validators/todo.ts:39,47` | Yes (422 only) | 03 |
| U21 | Titles have no maximum length and line breaks are allowed. This is a gap relative to 04 (1-200 code points, no internal line breaks), not extra behaviour. | `app/validators/todo.ts:8` | n/a | 04 (Use valid titles) |
| U22 | Stack-trace debug pages outside production; status pages only in production | `app/exceptions/handler.ts:11,18` | No | relates to E4 |
