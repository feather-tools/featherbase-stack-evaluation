# Encore.ts changes 03–05: re-check of the fixes

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **6222380** ("Progress: verifier findings on 03-05"). Confirmed on the branch ref and in the clone. The fix is **dcf02f9**. The branch also merges `impl/encore` (1f2e17b), which brings spec-only commits (changes 06–08, the D64 deferral); those are out of scope here.
- Fresh clone: `scratchpad/recheck-encore-6222380`. Encore gave it app id `3mime`. Scripts and logs are in `scratchpad/f5/`.
- Environment: Encore CLI 1.58.6, Node 24.12, `DOCKER_CONFIG=secrets/docker-anon`. The Encore daemon was not restarted. The host admin login was used only for `npm run test:migrate`.
- Port: `npm run serve` ran on an OS-picked free port. The browser tests pick their own port. The previews on 8101, 8103 and 8113 were not touched.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Controls were found by role and accessible name.
- Previous findings: `VERIFY.md` (F1–F4, plus sabotage 3).

## Verdict: ACCEPT

| Finding | Was | Now |
|---|---|---|
| F1 OpenAPI 3.1 invalid (03) | 7 `allowEmptyValue` errors | **fixed**: 0 errors under both official schemas and `openapi-spec-validator` |
| F2 `version` 1.5 / 1e30 / 2^31 → 500 (04) | 500 | **fixed**: every numeric input gets a 4xx, with no 500 and no rounding |
| F3 lost rename reply, then a new title → false "Saved." (04/05) | server kept B, UI said "Saved." | **fixed**: the server ends with the shown title. "Saved." appears only when that is true |
| F4 refused Create project / Save project / Create account → focus on BODY (05) | BODY | **fixed**: focus lands on the field or the button |
| Sabotage 3: focus after cancelling the rename of a deleted todo was not tested | survived | **pinned**: two tests, and both sabotages were caught |

03, 04 and 05 are now ACCEPT. 02 stays ACCEPT. Nothing regressed.

## 1. README in order, fresh clone

| Step | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 2 s | |
| `npx playwright install chromium` | 0 | 0 s | already present |
| `npm run build` | 0 | 3 s | |
| `npm run check` | 0 | 4 s | tsc, eslint, "contract is up to date" |
| `encore test` | 0 | 5 s | **37 passed** (5 files), up from 36 |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 2 s | **4 passed**; no `todo_encore_t_*` left behind |
| `npm run test:e2e` | 0 | 47 s | **83 passed**, up from 73 |
| `API_PORT=<free> npm run serve` | running | — | `/ready` 200 `{"ready":true,"schemaVersion":4}`; `/todos` 401 |

`git status --porcelain` showed 0 lines after every step and after each sabotage was restored. The source repo also had a clean status.

## 2. OpenAPI (F1)

- The served `GET /openapi.json` is semantically identical to the committed `todo/contract/openapi.json` (JSON-equal; only whitespace differs). It says `"openapi": "3.1.0"`, and `allowEmptyValue` no longer appears anywhere.
- **`@hyperjump/json-schema` 1.17.8** was freshly installed in `f5/oas`. Against `https://spec.openapis.org/oas/3.1/schema`: **valid, 0 errors**. Against `…/schema-base`: **valid, 0 errors**.
- **`openapi-spec-validator` 0.9.0**: `served.json: OK` (exit 0).
- The builder's contract test now also validates against the official `schema-base` (`e2e/contract.spec.ts`). `scripts/contract.ts` deletes `allowEmptyValue` from non-query parameters.
- `version` is now `integer`, with minimum 1 and maximum 2147483647. `projectId` is still `number` (old observation 7).

## 3. Numbers (F2)

These were sent by curl as raw JSON, against todo 1 (version 1) and project 1:

| Input | 1.5 | 1e30 | 2147483648 | 0 | -1 | "x" |
|---|---|---|---|---|---|---|
| PATCH `version` | 400 "whole number" | 400 (max) | 400 (max) | 400 (min) | 400 (min) | 400 |
| PATCH body `projectId` | 400 failed_precondition | 400 | 400 | 400 | 400 | 400 invalid_argument |
| POST body `projectId` | 400 failed_precondition | 400 | 400 | 400 | 400 | 400 invalid_argument |
| PATCH/DELETE `/todos/{id}` | 404 | 404 | 404 | 404 | 404 | 400 |
| PATCH/DELETE `/projects/{id}` | 404 | 404 | 404 | 404 | 404 | 400 |

- More values: `version` 9223372036854775808 and 1e400 → 400. `version` 2147483647 → 409 `aborted`, so the largest version is accepted as a version. Path `9223372036854775808` → 404, path `1e400` → 400. `version: 1.0` is accepted, as JSON-integer 1.
- **No rounding:** `/todos/1.5`, `/projects/1.5` and `projectId: 1.5` did not act on id 1. After all the probes, todo 1 was still "NumTodo" v1 and project 1 was still "NumProj".
- The server log has **0** `"code":"internal"` lines and no "out of range" errors.
- A fractional `projectId` still says "That project doesn't exist any more." (4xx; old observation 7).

## 4. Lost reply (F3), in a real browser

Every "reply lost" case used `route.fetch()` and then `abort('connectionreset')`, so the request reached the server. Server state was read with `GET /todos`. Script: `f5/lost.mjs`, **10/10 PASS**.

| # | What I did | Server ends with | UI | PATCHes sent (title@version, key) |
|---|---|---|---|---|
| A | rename → B, reply lost; edit to C, press Enter | **C** v3 | "Saved.", editor closed, row C | B@1 k1, C@1 k2 (409, my own B), C@2 k3 |
| B | B, reply lost; edit to C, press **Retry** | **C** v3 | "Saved." | B@1 k1, C@1 k2, C@2 k3 |
| C | B, network failure (nothing saved); edit to C, press Retry | **C** v2 | "Saved." | B@1 k1, C@1 k2 |
| D | B, reply lost; Retry unchanged | B **v2** (one effect) | "Saved." | B@1 k1, B@1 **k1** |
| E | B, reply lost; type C, then back to B, press Enter | B **v2** | "Saved." | B@1 k1, B@1 **k1** (B's key reused) |
| F | B lost; C lost as well; then D, press Enter | D v3 | "Saved." | B, C, D@1, D@2 |
| G | B lost; another user sets X; press Retry | **X** | no "Saved."; conflict shown with "Save mine anyway" | B@1 k1 ×2 → 409 |
| G2 | then "Save mine anyway" | B v4 | "Saved." | |
| H | B lost; another user sets X; edit to C, press Enter | **X** | conflict; no "Saved." | B@1, C@1 → 409, not taken as mine |
| I | B lost; C lands but its reply is lost; retype B, press Enter | B v4 | "Saved."; still B after reload | B@1, C@1, C@2 (lost), B@2, B@3 |

- How it works: the client keeps each unconfirmed attempt as (title, key, version). Saving a title that is still unconfirmed reuses that attempt's key. A new title gets a new key. The client treats a 409 as "my own lost save" only when `updatedBy` is me, the current title is one of my unconfirmed attempts, and the version is exactly one higher. It shows "Saved." only when the returned title equals the one sent (`src/TodoList.tsx`).
- The server's retry rule is unchanged: a matching `change_key` on the latest change returns the current row. With the client-side title check, a same-key/different-body reply can no longer produce a false "Saved.".
- New tests in `e2e/editing.spec.ts` cover Enter with a new title, Retry with a new title, and the same title (same key, version 2).

## 5. Focus after refusals (F4), by keyboard

Script: `f5/focus.mjs`, **9/9 PASS**. Each time I focused the button, pressed Enter and waited 900 ms.

| Action | Message | Focus after settling |
|---|---|---|
| Create project, 201 characters | "Titles can be at most 200 characters." | INPUT "New project title" (enabled) |
| Create project, network failure | "Not saved: couldn't reach the server." + Retry | INPUT "New project title" |
| Save project, 201 characters | "Titles can be at most 200 characters." | INPUT "Project title" |
| Delete project that has todos | "This project still has todos. …" | BUTTON "Delete project" |
| Create account, email taken (upper-case) | "That email is already taken." | BUTTON "Create account" (enabled) |
| Sign in, wrong password | "Wrong email or password." | BUTTON "Sign in" |
| Create account while busy (reply held 0.8 s), Enter ×3 | — | stays on the button (`aria-disabled="true"`); **1** signup request |

- *(Info, unchanged from before)* After a **successful** sign-up, focus is on `BODY`, because the form is replaced by the list. This is not one of the listed actions, so it is left as an observation.
- The new tests in `e2e/usability.spec.ts` check focus twice, 300 ms apart, to catch a late focus move.

## 6. Cancelling the rename of a deleted todo: the tests, and breaking them

I read the tests `usability.spec.ts` "Cancelling a rename of a deleted todo moves focus to the next todo's Delete" (Escape) and "…of the only, deleted todo moves focus to the new todo title" (Cancel button). They assert `{name, todo, enabled}` exactly, and `enabled` is false for BODY.

| # | Sabotage (in the clone, restored and rebuilt afterwards) | Result |
|---|---|---|
| 6a | removed `focusNeighbour(...)` from `cancelRename`'s gone branch | **caught**: both tests fail (27 run, 2 failed) |
| 6b | fallback target changed to a selector that doesn't exist | **caught**: the only-todo test fails (1 of 2) |
| extra | `saveRename` resends the first unconfirmed attempt (the old F3 behaviour); Create account `disabled={pending}` again; Create project `disabled` while pending | **caught**: both "After a lost rename reply, a new title …" tests and "A refused Create account … leaves focus on Create account" fail. Re-disabling Create project alone **survives**, but the behaviour is still correct: `save()` moves focus to the field after a refusal, so a disabled button no longer strands focus. This is not a gap |

After restoring: the 2 focus tests pass, and `git status` shows 0 lines.

## 7. Regression of 02–05

- The full suites in §1 all pass: 37 server, 4 migration, 83 browser.
- My earlier browser scripts were re-run unchanged against this build (screenshots now go to `f5/screens`):
  - `browse-02-04.mjs`: **38/38**. It covers sign-up, sign-in, sign-out, wrong password, "Created by"/"Last changed by", priority, projects (create, move, filter, delete busy), title rules, "Someone saved first", "Someone deleted it", server unreachable and Retry once, and lost add reply with Retry giving one todo. The password appears in 0 of 106 responses. The old F3 check now passes: "Edit C" is on the server with "Saved.". "Retry C" is on the server with "Saved.".
  - `browse-05.mjs`: **29/29**. It covers the keyboard walk, focus after add, rename, cancel, delete and done, visible focus, the success-then-problem status, the 320/390/1440/zoom layouts, "Hear an error" (1 live region), names and states, and axe with **0 violations** on 7 states (light and dark).
- Not repeated: the database-outage walk (the e2e suite has it) and the upgrade from change 01. Neither migrations nor the server code involved changed, apart from the `version` bounds.

## Observations (unchanged from VERIFY.md; each is the owner's call)

1. A lost **add** reply, then Enter instead of Retry, still makes a duplicate: the server has 2 and the UI shows 1 until reload (re-run: 1 → 2).
2. Focus is on `BODY` after a successful sign-up or sign-in.
3. `projectId` is typed `number`, and a fractional one is answered "That project doesn't exist any more." (400).
4. Emoji are counted as code points; idempotency keys are global across users; the first-second outage hang; the other items from VERIFY.md. None were in this fix's scope.

## Cleanup

- Stopped my `npm run serve` (the port is free, and no `encore run` is left). Previews on 8101, 8103 and 8113 are still running and were never touched.
- Deleted Encore namespace `e2e` for app `3mime`. Removed containers `sqldb-3mime-{default,test-default}-…` and their 3 anonymous and named volumes. The Docker container and volume lists match the snapshot taken before the run.
- Host databases are only `todo_encore` and `todo_encore_dev`. No `todo_encore_t_*` is left.
- The clone stays in the scratchpad at 6222380, with a clean status.
