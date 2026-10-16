# Elysia changes 03–04: re-check of the five fixes

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-06`, HEAD **0e5475b** ("Progress: verifier fixes for changes 03-04"). Confirmed on the branch ref and in the clone. The fix commit is f438336.
- Fresh clone: `scratchpad/recheck-elysia-0e5475b`, nothing built beforehand. It was not modified; its `git status` was clean at the end.
- Findings re-checked, from [VERIFY.md](VERIFY.md): F1 (OpenAPI 3.1 validity), F2 (bad-response test), F3 (ids), observation 1 (typing during an add) and observation 2 (page load during an outage).
- Environment: Bun 1.3.9 and Homebrew PostgreSQL 17 on :5432. Throwaway databases: `todo_elysia_t_r1` on :5432. `todo_elysia_t_r2` was deliberately never created. `todo_elysia_t_r3` lived on a private PostgreSQL 17 cluster the verifier started itself (`initdb` in the scratchpad, OS-picked port 56942, TCP only). `todo_elysia` and `todo_elysia_dev` were not touched.
- Ports: all OS-picked. Server A 55204 (on r1), server B 56885 (on the missing r2), server C 56945 (on the private cluster). `lsof` showed each listener was a process this verifier started.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. The script is `scratchpad/recheck-browse.mjs` and its results are in `recheck-browse.json`.

## Verdict: ACCEPT

All five fixes hold. F1, F2 and F3 each have a regression test that fails when the fix is removed, and both UI observations now behave as asked. The regression pass is clean. The remaining notes below are observations, not FAILs.

| Finding | Result | Evidence |
|---|---|---|
| F1 OpenAPI 3.1 | **fixed** | swagger-parser: valid. Official OAS 3.1 `schema-base` (hyperjump): valid. List `items` resolve to `#/components/schemas/Todo` and `Project`. 204s have no `content`. There is no `$id`, no `nullable`, and no `""` or UI paths |
| F2 bad-response test | **fixed** | Removing the list's `200` schema makes the test fail (expected 500, got 200). Putting back the old crash fails it too, because the log line is asserted |
| F3 ids | **fixed** | 2.6, 1e30, 9223372036854775808, -1 and 0, as body `projectId` (POST, PATCH) and as path id (todos PATCH/DELETE, projects PATCH), all get 422. There were 0 500s and nothing changed in the database |
| Obs 1 typing during add | **fixed** | new text kept, and a priority chosen mid-save is kept; one add |
| Obs 2 outage on load | **fixed** | database stopped: "The database is unavailable…" with **Try again**, no sign-in form. 401 still shows sign-in |

## 1. README in order, fresh clone

The README's "full check from a clean clone" sequence, with `DATABASE_URL` → `todo_elysia_t_r1`:

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` | 0 | 1 s |
| `bunx playwright install chromium` | 0 | 0 s (already present) |
| `bun run db:migrate` | 0 | 0 s |
| `bun run build` | 0 | 1 s |
| `bun run check` (tsc + openspec validate) | 0 | 2 s |
| `bun run test` | 0 | 32 s: **API 53 pass / 0 fail; browser 68 passed** (it was 50 / 66 at a2f93f9) |

`git status --porcelain` showed 0 lines after the steps and after each sabotage was restored. The suite left no `todo_elysia_t_*` databases behind.

## 2. Production start and the served OpenAPI document (F1)

`bun run start` on r1 answered readiness 200. `GET /api/openapi/json` returned 24,812 bytes with `"openapi": "3.1.2"`, and `/api/openapi` returned 200. The paths are the nine API paths only: `/api/auth/{me,sign-in,sign-out,sign-up}`, `/api/health/ready`, `/api/projects`, `/api/projects/{id}`, `/api/todos` and `/api/todos/{id}`. There is **no `""`, `/*` or `/api/openapi*` path**.

Validators, run via npx or npm in `scratchpad/oas-validate/` against the served file:

| Validator | Result |
|---|---|
| `@apidevtools/swagger-parser` `validate` + `dereference` | **valid**. The list 200 `items` dereference to the full Todo (10 properties) and Project (3). Sign-out and both deletes (204) have no `content` |
| `@hyperjump/json-schema` against `https://spec.openapis.org/oas/3.1/schema-base` (every Schema Object checked as JSON Schema 2020-12) | **valid** |
| `@redocly/cli` 2.55.0 `lint`, `spec` ruleset (structural only) | 25 errors, all of one kind: "Property `error` is not expected here", from Elysia's custom `error` message keyword inside schemas. OAS 3.1 lets Schema Objects carry extra keywords without the `x-` prefix, so Redocly's `struct` rule is stricter than the spec here. The default `recommended` ruleset adds style findings: 4 `security-defined` (the public operations), `no-empty-servers`, `info-license`, 2 `operation-4xx-response`, and an unused `User` component |
| `openapi-spec-validator` 0.9.0 (V31) | 19 errors, all "0 is not of type 'string'". See note 1 |

This fixes F1: all four earlier problems are gone. The repair lives in `src/server/api-docs.ts` (post-processing the plugin's document), and a new test validates the served document with hyperjump and `@readme/openapi-parser`.

**Note 1 (observation, not a FAIL): how `t.Integer` is published.** Every id and version is published as `anyOf: [{type: "string", format: "integer", default: 0}, {type: "integer", minimum: 1, …}]`. That comes from Elysia's `t.Integer`, which also accepts numeric strings. Two consequences:
- The `default: 0` doesn't match its own `string` branch or `minimum: 1`. JSON Schema only *recommends* that a default validate, which is why the official schema passes and openapi-spec-validator doesn't.
- The document tells a client that a Todo's `id`, `projectId` and `version` may be strings in responses. The server never sends strings, so this is looser than reality, not wrong.

## 3. Ids (F3)

Signed in by curl on server A, with projects 1–3 and a todo in project 1. After every request the verifier read the todo's `project_id` and `version` from the database. Full log: `scratchpad/r-ids.txt`.

| Sent | Response |
|---|---|
| body `projectId` 2.6, 1e30, 9223372036854775808, -1, 0: `POST /api/todos` and `PATCH /api/todos/1` | **422** `{"error":"Project must be a project id or null"}`. Nothing added, todo unchanged (project 1, v1) |
| body `projectId` as strings "2.6", "1e30", "9223372036854775808", "-1", "0", "abc", "" | 422, same message |
| path id 2.6, 1e30, 9223372036854775808, -1, 0, abc: `PATCH`/`DELETE /api/todos/:id` | **422** `{"error":"Todo id must be a whole number from 1 to 9007199254740991"}` |
| same path ids on `PATCH /api/projects/:id` | **422** `{"error":"Project id must be a whole number from 1 to 9007199254740991"}` |
| nonexistent project: `projectId` 99 on POST and PATCH | **422** `{"error":"That project doesn't exist"}`, as the README documents ("422 … unknown priority or project") |
| nonexistent todo/project in the path, 99 | 404 `Todo not found` / `Project not found` |
| **`/api/todos/1e3`** (PATCH, DELETE; also `/api/projects/1e3`) | **404 "Todo not found"**. The path is read as the number 1000, which doesn't exist: `/api/todos/2e0` changed todo 2 |

The server log had no `Unhandled`, `out of range` or `PostgresError` lines. The earlier 500 on 9223372036854775808 and 1e30, and the silent rounding of 2.6 to project 3, are both gone.

**Note 2 (observation): other spellings of a whole number are accepted.** Path ids go through JavaScript number parsing, so `2e0`, `0x2`, `+2` and `%202` (a leading space) all addressed todo 2 (200). In a JSON body, the string `"2"` is accepted as project 2 (201 on POST, 200 on PATCH), and `1.0` as 1. None of these round a fraction or reach the database out of range; they are the same whole number written differently. The README says ids are "whole numbers from 1 to 9007199254740991", which these are. Whether `"2"` and `0x2` should be refused is the owner's call.

## 4. The bad-response contract test (F2)

The test is `Scenario: The server builds a bad response` in `tests/api/priority-and-contract.test.ts`. It makes the title column nullable, blanks the titles and lists. It then asserts 500 `{"error":"Something went wrong"}` and that exactly one line was logged: `Response broke the contract at /0/title: Expected string`. The handler no longer crashes on a null title (`todos.ts` guards `titleProblem`), so the fault now reaches response validation.

| Sabotage (scratch clone, restored each time) | Result |
|---|---|
| removed `200: t.Array(t.Ref('Todo'))` from `GET /todos` | **caught**: the test fails "Expected: 500, Received: 200". The API suite is 52 pass / 1 fail |
| put back the old crash (`titleProblem(todo.title)` without the guard) | **caught**: the test fails, because the log holds "Unhandled error: TypeError…" instead of the contract line |

After restoring: the test passes (1/1), and `git status` is clean.

## 5. Browser

### Typing while an add is saving (observation 1)

On server A, `POST /api/todos` was held for 1.5 s with `page.route`:

| Check | Result |
|---|---|
| "First" → Add; while saving, the field is editable and replaced with "Second" | **PASS**. "First" was added once; the field kept "Second"; status "Added “First …”"; focus stayed in the field |
| "Third", Enter; while saving, typed " and more" and pressed Enter again | **PASS**. The field kept "Third … and more". The server has "Third" ×1, and the second Enter mid-save sent nothing |
| New todo priority High → Add; while saving, switched to Low | **PASS**. Added as high; the selector kept Low |
| (info) cleared and retyped exactly the same text while saving | The field is cleared after the reply, because the text equals what was sent. This is the intended rule ("clear only what was added") |
| (info) lost reply, then edited the text | Editing clears the error and its **Retry** button and starts a new add (`TodoList.tsx` 238–241). This is change 04's existing design and not part of this fix |

### Opening the app while the database is unavailable (observation 2)

| Case | `/api/auth/me` | Page | Result |
|---|---|---|---|
| **Real outage**: the verifier signed up on server C and added a todo, stopped its private cluster (`pg_ctl stop`), then reloaded | 503 | alert "The database is unavailable, so the app can’t load your todos right now. Nothing is lost. Try again shortly." + **Try again**; no "Sign in" heading, no Email field. Tab reaches Try again. Try again while still down shows the same message. After restarting the cluster, Try again shows the list, still signed in, with the todo kept | **PASS**. Screenshot: `screens/recheck-outage.png` |
| Server B, whose `DATABASE_URL` names a database that doesn't exist, loaded with a session cookie | **500** | alert "Something went wrong on the server, so the app can’t load right now. Try again shortly." + Try again; no sign-in form | not the sign-in form (see note 3). Screenshot: `screens/recheck-missing-db.png` |
| `/api/auth/me` aborted (server unreachable) | — | "Couldn't reach the server. Try again shortly." + Try again → list after unrouting | PASS |
| **401**: no cookie, a forged `session` cookie, and a signed-in user whose cookies were cleared | 401 | "Sign in" heading and Email field, no alert, no Try again | **PASS** |

**Note 3 (observation): a missing database is a 500, not a 503.** `isDatabaseUnavailable` (`src/server/errors.ts`) only counts connection failures (`ERR_POSTGRES_CONNECTION*`, `ECONNREFUSED`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`). PostgreSQL's "database … does not exist" is therefore a 500, and the log shows `Unhandled error: PostgresError: database "todo_elysia_t_r2" does not exist`. Readiness on the same server says 503 "The database is unavailable". A missing database is a misconfiguration rather than an outage, and the page still avoids the sign-in form. But the API and readiness disagree about it. Owner's call.

## 6. Quick regression (browser, server A)

**PASS**. A fresh account signed up and created project "Reg …", then chose it and added Alpha, Bravo and Charlie. It renamed Alpha (Rename → Todo title → Save) and ticked Bravo done. Counts were All 3 / Open 2 / Done 1, the Open filter showed [Charlie, Alpha renamed], and Done showed [Bravo]. Moving Charlie to "No project" with the row's Project select changed the counts to All 2 / Open 1, and Charlie appeared under No project. Moving it back gave All 3. After a reload, the order was [Charlie, Bravo, Alpha renamed] and Bravo was still done.

## 7. Cleanup

The verifier stopped servers A, B and C and confirmed each port had no listener afterwards. It stopped the private cluster and deleted its data directory, and dropped `todo_elysia_t_r1`. `todo_elysia_t_r2` was never created, and `todo_elysia_t_r3` went with the private cluster. The remaining `todo_elysia*` databases are `todo_elysia` and `todo_elysia_dev` only. The Homebrew postmaster was not touched. The scratch clone remains in the scratchpad with a clean `git status`.
