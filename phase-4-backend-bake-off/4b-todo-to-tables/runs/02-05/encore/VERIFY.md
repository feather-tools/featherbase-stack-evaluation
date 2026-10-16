# Encore.ts changes 02–05: stop-point verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/nice-wing-161390`, HEAD **ebc9e7c** ("Progress: change 05"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-encore-05`, nothing built beforehand. Encore gave it local app id `b2hp4`. A second clone `scratchpad/e05/up01` was checked out at the accepted change-01 commit **c48b8e9** for the upgrade check (app id `ki6og`, so it had its own Encore database).
- Environment: Encore CLI v1.58.6, Node 24.12.0, every docker/encore command with `DOCKER_CONFIG=secrets/docker-anon`. The Encore daemon (pid 12001) was not restarted. Host PostgreSQL 17: the admin login was used only for `npm run test:migrate` (it creates and drops its own `todo_encore_t_*`) and for one throwaway database `todo_encore_t_v05up`. `todo_encore` was only read (selects). `todo_encore_dev` was not touched.
- Ports: all OS-picked (50081 `npm run serve`, 50902 for the upgrade server, a free `WEB_PORT` for `npm run dev`). The browser tests pick their own. Each listener was a process this verifier started, and each was stopped.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Scripts in `scratchpad/e05/` (`browse-02-04.mjs`, `browse-05.mjs`, `browse-screens.mjs`, `browse-outage.mjs`, `browse-upgrade.mjs`, `dev-ui.mjs`, `gone-focus.mjs`, `oas/contract-probe.mjs`). Controls were found by role and exact accessible name. axe-core came from the repo's own `node_modules/axe-core`.
- Specs: the canonical `spec/openspec/changes/01–05` and `spec/ENGINEERING.md`. The builder's gap log `docs/spec-changes-for-upstream.md` (items 1–20) was read; its choices are treated as interpretations. Production hardening is deferred (D64/S25): the builder's change-03 production start is reported, not graded.

## Verdicts

| Change | Verdict | Why |
|---|---|---|
| 01 (regression only) | no regression | All 01 tests pass (27 browser + 7 server). Bad path ids → 404/400, NUL titles → 400, restart keeps data |
| **02 Users** | **ACCEPT** | Every scenario passes in the browser and the API. The password is in no response (105 browser responses and every curl response); stored as `scrypt$…` |
| **03 Priority and contracts** | **NOT YET** | F1: the published document is not valid OpenAPI 3.1 under the official schema. Everything else passes, including the bad-response test (proven by removing the check) and the upgrade |
| **04 Projects and reliable editing** | **NOT YET** | F2: a fractional or too-large `version` gives 500. F3: after a lost rename reply, a changed title is dropped while the UI says "Saved.". All 12 scenarios pass as written |
| **05 Everyday usability** | **NOT YET** | F4: after a refused Create project, Save project or Create account, focus lands on `<body>`. Every scenario, the layouts and axe (0 violations on 7 states) pass |

### FAILs

**F1 (03, *A published API contract*: "an OpenAPI 3.1 document").** `GET /openapi.json` (identical to the committed `todo/contract/openapi.json`) says `"openapi": "3.1.0"`. Seven parameters carry `allowEmptyValue: true`, and none of them is a query parameter: the `id` path parameter of PATCH/DELETE `/todos/{id}` and PATCH/DELETE `/projects/{id}`, and the `idempotency-key` header of POST `/todos`, POST `/projects` and PATCH `/todos/{id}`. OAS 3.1 allows `allowEmptyValue` only on query parameters.
- The official OAS 3.1 schema (`@hyperjump/json-schema`, both `oas/3.1/schema` and `schema-base`) gives **invalid, 7 errors**, all `…/parameters/N/allowEmptyValue`. `openapi-spec-validator` 0.9.0 (3.1.0) gives **invalid** ("'allowEmptyValue' was unexpected").
- `@apidevtools/swagger-parser` and `@redocly/cli lint --extends=spec` both say valid.
- With the 7 keys removed by script, all four validators pass with 0 errors, so this is the only problem.
- The keys come from Encore's generator (`encore gen client --lang=openapi`), and `scripts/contract.ts` keeps them. The builder's "Use the API from the document alone" test validates with swagger-parser only, which is why it didn't catch this.
- Otherwise the document is usable on its own: a cookie security scheme; per-status error responses (400/401/404/409/500/503) with distinct schemas; `details.rule`; `details.current`. Every live response I sent, errors included (37 requests), validated against it with Ajv 2020 (checklist #19).

**F2 (04, checklist #7 bounded ids; 03 "a bad one rejected with a clear error").** `PATCH /todos/:id` with `version` set to `1.5`, `1e30`, `2147483648` or `9223372036854775808` → **500** `{"code":"internal","message":"an internal error occurred","internal_message":"the request could not be completed"}`. The log says `error serializing parameter 8: out of range integral type conversion attempted` (the `version INTEGER` column). The contract types `version` as `number`, so these requests are valid by the document and still become server errors. `-1` and `0` give 409, and `"1"`/`null` give 400. Path ids are fine: `1.5`, `1e20`, `2^63`, `-1` and `0` give 404, and `abc`/`0x2`/`NaN` give 400. Body `projectId` values `2.6`, `1e30`, `2^63`, `-1` and `0` give 400 `failed_precondition` "That project doesn't exist any more." (no rounding, no 500).

**F3 (04, *Failed saves can be retried* / *No duplicates from lost replies*; 05 *Feedback says what's happening now*).** This is a second change dropped under a false "Saved.".
1. Rename "Edit me" → "Edit B". The PATCH reaches the server but its reply is lost (`route.fetch()` then abort). The UI shows "Not saved: couldn't reach the server." with Retry, and the server has "Edit B".
2. I change the text to **"Edit C"** and press Enter.
3. Result: the server still has **"Edit B"**, the editor closes, the row shows "Edit B", and the status line says **"Saved."**

The cause is that `runRename` resends the rename's original `Idempotency-Key` with the new title. The server's retry rule (`change_key === key`) returns the first result and ignores the new body.

A variant: a network failure (nothing saved), then I edit to "Retry C" and press **Retry**. `retry` replays the captured `ed`, so "Retry B" is saved, the editor closes with "Saved.", and "Retry C" is lost.

The spec's own scenario (Retry with the text unchanged) passes.

**F4 (05, *Everything by keyboard*: "After adding, saving … focus MUST land on a sensible, enabled control, never on nothing").** By keyboard, focus the button and press Enter:
- **Create project** with a 201-character title: alert "Titles can be at most 200 characters.", focus = `BODY`.
- **Save project** (renaming a project) with 201 characters: same alert, focus = `BODY`.
- **Create account** with a taken email: alert "That email is already taken.", focus = `BODY`.
- *(Info)* After a successful sign-up or sign-in, focus is on `BODY` too, because the form is replaced by the list.

The cause is that these buttons get `disabled={pending}` while saving, and Chrome drops focus from a control that becomes disabled. The builder avoided this for todo controls, and says so in design.md, but not in `Projects.tsx` or `SignIn.tsx`. `Projects.save()` restores focus only on success. The todo equivalents are fine: a refused todo Save by its button lands in "Todo title".

## 1. README in order, fresh clone

| Step | Exit | Time | Notes |
|---|---|---|---|
| `npm ci` | 0 | 3 s | |
| `npx playwright install chromium` | 0 | 0 s | already present |
| `npm run build` | 0 | 3 s | |
| `npm run check` | 0 | 4 s | 3× tsc, eslint, "contract is up to date" |
| `encore test` | 0 | 6 s | **36 passed** (5 files) |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 1 s | **4 passed**; no `todo_encore_t_*` left |
| `npm run test:e2e` | 0 | 45 s | **73 passed** |
| `API_PORT=<free> npm run serve` | running | 3 s | `/ready` 200 `{"ready":true,"schemaVersion":4}`, `/todos` 401 |

- `git status --porcelain` showed 0 lines after every step, after the dev run, and after each sabotage was restored.
- **Dev (#2):** `WEB_PORT=<free> API_PORT=<serve port> npm run dev` works: sign up, add "From vite dev", reload, and it is still there. The only console errors were the two expected 401s from "who am I" before signing up.
- **Stop (#8):** SIGTERM freed the port in 0.07 s, with no `encore run` left. After a restart on the same port, `GET /todos` was byte-identical and the old session cookie was still valid.
- **Production path (built in 03, not graded):** `build:prod` / `migrate` / `start` exist. I used only `npm run migrate` (§2).

## 2. Upgrade keeps data (c48b8e9 → ebc9e7c)

1. In the c48b8e9 clone (its own Encore app and database) I ran `npm run serve` and added 9 todos through the API: "Pay rent", "Buy milk", "Call Sam", "Draft report", "Old typo titel", "To be deleted", "Emoji 😀 party 🇮🇳", a 230-character title and "line one\nline two". I marked 2 done (Pay rent, Call Sam), renamed one (→ "Old typo title") and deleted one. 8 remained at schema version 1, and I stopped the server.
2. **Encore's own path:** in the same folder I checked out ebc9e7c, ran `npm ci` and `npm run build`, then `npm run serve`. Encore reported "Running database migrations done (250ms)" and `/ready` said version 4. `id, title, done` are **identical** for all 8 (JSON aggregate compared), and every todo is `normal` with no project, no creator or last changer, and `version 1`. A restart with nothing pending left rows, `schema_migrations`, tables and columns **identical**.
3. **Builder's `npm run migrate`:** I copied the version-1 database with `pg_dump` from the Encore container into host `todo_encore_t_v05up`. The first run applied 2, 3 and 4 (exit 0), and `id, title, done` were identical. The second run printed "up to date at version 4; nothing to do", and the full snapshot was identical.
4. **Browser, upgraded app:** the order was kept and the done states were kept, with no "Created by"/"Last changed by" and Normal / No project. **Titles to fix** lists the 230-character title ("is longer than 200 characters") and the two-line title ("has a line break"), both unchanged. Screenshot: `screens-encore-05/upgraded-1440.png`.

**Real database `todo_encore` (read-only):** schema version 4, 1 user (`alex@example.com`), 0 projects, and todos 1, 2, 3 and 5 exactly as in `docs/real-data.md` (id 4 deleted, 1 and 3 done, 3 high).

## 3. Scenarios: browser (B, by accessible names) and API (A)

| Change | Scenario | Result | Evidence |
|---|---|---|---|
| 02 | Create an account | PASS (B, A) | "Create account" → list, "Signed in as …" |
| 02 | Email already used | PASS (B, A) | upper-cased email: alert "That email is already taken.", still signed out, 1 row in `users`. API 409 `already_exists` |
| 02 | Sign in | PASS (B, A) | email in any case works |
| 02 | Wrong password | PASS (B, A) | alert "Wrong email or password.", no "New todo title". Unknown email gets the same 401 |
| 02 | Not signed in | PASS (B) | sign-in form; no "Todos" list, no "New todo title" |
| 02 | Sign out (no scenario) | PASS (B, A) | still signed out after reload |
| 02 | Someone else changes my todo | PASS (B, two contexts; A) | "Created by ann-…", "Last changed by bob-…" |
| 02 | Todos from before accounts | PASS | §2 step 4 |
| 02 | API without signing in | PASS (A) | 10 operations (todos, projects, title-problems, me) → 401 `unauthenticated`. A forged cookie also gets 401 |
| 02 | Look for my password | PASS (A, B) | 0 hits in every curl response (headers and bodies) and 105 browser responses |
| 03 | Make it urgent | PASS (B, A) | High after reload; done and order unchanged |
| 03 | Add without choosing | PASS (B, A) | "New todo priority" starts Normal; the added todo is `normal` |
| 03 | Upgrade my list / Upgrade a populated database | PASS | §2 |
| 03 | Use the API from the document alone | **FAIL (F1)** | invalid under the official 3.1 schema; usable otherwise |
| 03 | A bad priority | PASS (A) | add, change, and change+done with "urgent" → 400 `invalid_argument`; nothing changed. `null` → 400 |
| 03 | The server builds a bad response | PASS | test proven: §4 sabotage 1 |
| 04 | Create a project | PASS (B, A) | "Home" appears in group "Project" |
| 04 | Move a todo | PASS (B) | Home → Errands; title, High and Done kept |
| 04 | One project's open work | PASS (B) | Errands + Open → only "Post letter"; "All 2", "Open 1", "Done 1" |
| 04 | Delete a busy project | PASS (B, A) | alert "This project still has todos. Move or delete them first."; todos and projects dumps identical. API 400 `failed_precondition` |
| 04 | A title that's too long | PASS (B add + rename, A, projects too) | "Titles can be at most 200 characters.", text kept, `aria-invalid` |
| 04 | Emoji count as characters | PASS for single-code-point emoji (see O1) | 50 😀 + 50 é + 100 a saved exactly |
| 04 | line breaks / blank / NUL | PASS (A) | `\n`, `\r`, U+2028 → 400 `line-break`; blank → `blank`; NUL (add, rename, project create and rename) → 400 |
| 04 | Someone saved first | PASS (B, two contexts; A) | alert "…Their title: “Race by Sam”", my "Race mine" kept; "Save mine anyway" saves. API 409 with `details.current` |
| 04 | Someone deleted it | PASS (B, A) | "This todo no longer exists. Your text is kept above; it won't be added again."; not recreated; Escape → a neighbour's Delete |
| 04 | The server can't be reached | PASS (B, PATCH aborted) | "Not saved: couldn't reach the server." + Retry, text kept; Retry → 1 PATCH, saved once (version 2) |
| 04 | The reply is lost | PASS (B, A) | server had 1 after the lost reply; Retry → still 1, also after reload. API: same key → same todo; 3 parallel with one key → 1 todo |
| 04 | The database goes away and returns | PASS (B, own Encore container stopped/started) | add, rename and done each refused: "The database is unavailable, so nothing was saved. Try again shortly." + Retry, text kept, checkbox reverted. Afterwards add and rename save once, and nothing earlier is lost. No app restart needed |
| 04 | Database down (readiness) | PASS | 503 `unavailable` "not ready: the database is unavailable" (2.0 s), then 200 after restart |
| 04 | (Obs 2 of the other stacks) typing during an add | PASS | POST held 1.5 s: field kept "First Second"; one "First" |
| 04 | (other stacks) page opened during an outage | PASS | alert "Couldn't reach the app. Reload to try again.", not the sign-in form; recovers on reload |
| 05 | Work without a mouse | PASS | keyboard sign-up. Add ×2 (focus stays in "New todo title"). Rename via Enter → "Todo title" → Enter → that row's Rename. Escape and Cancel → that row's Rename. Delete → neighbour's Delete. Space ticks Done. Type-ahead "h" sets High. Done in the Open view → neighbour's Done. Each action once (DB) |
| 05 | Focus after every listed action | **FAIL (F4)** | projects and sign-up buttons |
| 05 | Focus always visible | PASS | first 30 tab stops have `solid 2px` outlines |
| 05 | A success, then a problem | PASS | "Saved." then a 201-character rename: status empty, 1 alert tied by `aria-describedby`, no "Saved." anywhere; a later success clears it |
| 05 | A phone with long titles | PASS | 320, 390, 1440, 720@2× (1440 at 200%) and 640@2×: no sideways scroll, all 32 controls within the width; priority and rename work on the 200-character row. With a 200-character unbroken title, a 138-character project name and a long email |
| 05 | Hear an error | PASS | the message is in exactly 1 live region, before and after pressing Enter again; `aria-invalid=true`, description "Titles can be at most 200 characters." |
| 05 | Names and states | PASS | 0 unnamed controls; filters `[pressed]`; `checkbox "Done" [checked]`; row controls described by the title (`aria-snapshot.yml`) |
| 05 | axe wcag2a/aa, 21a/aa, 22aa | PASS | 0 violations on sign-in, sign-in error (light and dark), list 1440 light and dark (done rows, "All 14"), rename error, and list at 390 |

Screenshots (`scratchpad/screens-encore-05/`): `320.png`, `390.png`, `1440.png`, `1440-zoom200.png`, `1280-zoom200-as-builder.png`, `*-renaming.png`, `rename-error-1440.png`, `list-1440-dark.png`, `outage-open.png`, `upgraded-1440.png`, `390-zoom200-info.png`.

**Not checked:** a real screen reader, real zoom, Firefox, Safari, real devices. The README says the same.

### Observations (not FAILs; each is the owner's call)

1. **Emoji are counted as code points** (logged gap 12). A title of 200 visible characters that includes 👨‍👩‍👧, 🇮🇳 and 👍🏽 (206 code points) is refused with "Titles can be at most 200 characters." Adonis and Elysia count graphemes.
2. **A lost add reply, then Enter/Add instead of Retry, makes a duplicate.** The field keeps the text and Add stays enabled. The second Enter uses a new key: the server gets 2 "Lost bread", while the UI shows 1 until reload.
3. **The first second of an outage** (logged gap 17): a request sent 0.3 s after the database stopped hung **32 s** before its 503. Later requests were refused in about 2 ms.
4. Idempotency keys are global across users (Bob sending Ann's key gets Ann's todo). Reusing a key with a different body silently returns the first result; this is the server half of F3.
5. `POST /auth/signup` with a padded email → 400 "value is not an email" (`IsEmail` runs before trimming). The browser strips the spaces anyway.
6. While the list is loading or has failed, the filter buttons show "All"/"Open"/"Done" with no counts (checklist item 17; from the code). The loading and failed messages are shown.
7. Contract details: the `version` description is cut mid-sentence ("If the todo has changed since, the"); `projectId`/`version` are typed `number`, not `integer`; a fractional `projectId` says "That project doesn't exist any more."
8. At 195 CSS px (390 at 200%, below the spec's 320) the Project selects overflow by 13 px.
9. `docs/real-data.md` commits the real-data user's password in plain text.
10. `PATCH` with only `version` bumps the version and `updatedBy` although nothing changed.

## 4. Break-the-behaviour (scratch clone, restored and rebuilt each time)

| # | Sabotage | Test(s) | Result |
|---|---|---|---|
| 1 | removed `checkResponses` from the service middlewares (03 enforcement) | `encore test todo/priority.test.ts`; e2e "The server builds a bad response" | **caught** by both (e2e: expected 500, got 200) |
| 2 | create ignores the `Idempotency-Key` (04 lost reply) | `editing.test.ts`; e2e "The reply is lost" | **caught** by both |
| 3 | no focus move when cancelling the rename of a deleted todo (05 focus) | `e2e/editing.spec.ts` + `usability.spec.ts` (19 tests) | **survived**: 19/19 pass, although focus goes to `BODY` (confirmed by script). The behaviour is correct at HEAD (→ neighbour's Delete); no test pins it |
| 4 | dropped `AND version = …` (04 competing edits) | `editing.test.ts`; e2e "Someone saved first" | **caught** (2 unit + 1 e2e) |

## 5. Traceability

- **Scenarios → tests:** all 32 scenarios of 02–05 have a test with the scenario's exact name. Assertions use exact values (`toEqual`, `toHaveText` with arrays, exact alert text). 02, 03 and the 04 editing scenarios are tested at both levels. The upgrade scenarios are in `scripts/migrate.test.ts`, and the 05 scenarios are browser only.
- **Gaps:**
  - "Use the API from the document alone" validates with swagger-parser only (F1).
  - Focus after cancelling on a deleted todo is untested (sabotage 3), as are focus after refused project and sign-up actions (F4).
  - Editing the text after a failed or lost rename is untested (F3).
- **MUSTs without a scenario, tested:** sign out; passwords stored hashed; changes need sign-in; a failed migration can be retried; readiness includes the schema version (`SCHEMA_VERSION is the newest migration`); projects rename and delete; take a todo out; existing todos start without a project; line breaks; existing titles listed, not changed; focus visible; states exposed; 320/640/768/1440 widths.
- **Tests → spec:** tests beyond the scenarios trace to requirement text or to each change's "Built beyond the spec" list. Present in 02 (8 items), 03 (4), 04 (8) and 05 (4), all marked polish. Not on a list: "A project that no longer exists is refused" and "A retried change is not a conflict", both reasonable consequences of 04. tasks.md is fully ticked (4/5/5/4).
- **Change-01 carry-overs** (from the change-02 prompt): all present. 01's design.md lists field clearing, rename autofocus and opening on All. "A database failure shows nothing about the database" fails without the middleware (builder's check; not repeated). Both straight-away view tests exist.

## 6. Spec files vs canonical

- `openspec/changes/01, 02, 04, 05` are identical to `spec/openspec`, excluding design.md and tasks.md.
- **03 differs:** the branch still has the pre-deferral wording ("MUST run as a separate migration step … against the real database"). ENGINEERING.md still has the "production start" rule in place of the D64 deferral note.
- The coordinator's request (16:34) to `git merge impl/encore` was refused by the permission check, as the builder reported. `impl/encore` is not an ancestor of HEAD.
- The branch's wording is stricter than the canonical one, and the implementation satisfies both. Changes 06–08 are out of scope.

## 7. Framework findings and Encore tooling

- **Encore's OpenAPI generator** is experimental: it emits 3.0 (builder's finding). It also adds `allowEmptyValue` to path and header parameters, which survives into the 3.1 document (F1). Encore validates requests from TypeScript types, but not responses; responses are checked by custom Ajv middleware against the committed document.
- Encore's number type is a float: a fractional or huge body integer reaches the SQL driver and fails there (F2). Path ids needed a custom `checkId`.
- Auth handlers run outside service middleware, so outage handling and error hiding are duplicated in `auth.ts` (builder's finding, verified: 401/503 bodies are clean). The connection pool waits 30 s when the database is gone (observation 3). `encore run` reconnects on its own after the container restarts on a new port (verified).
- **Encore MCP / skills use (transcript counts + `docs/progress.md`):**
  - `encore-local` MCP was called **14 times** in the whole build: `call_endpoint` 5, `search_docs` 3, `query_database` 3, `get_docs` 2, `get_trace_spans` 1.
  - The `encore-auth` skill was invoked once (15:27).
  - For comparison: Bash 246, Playwright MCP about 70 (mostly the change-05 keyboard walk).
  - **Helped:** traces found a missing-migration 500 in one step; `query_database` confirmed scrypt hashes and migration state; `search_docs` found typed `Cookie`; contract middleware exposed missing endpoints.
  - **Didn't help:**
    - `call_endpoint` needs `auth_payload` once an auth handler exists.
    - `get_docs` 404s on the self-hosting pages.
    - Nothing covers self-hosting, infra config, outages, pool timeouts or readiness.
    - `query_database` is read-only, so the builder used `encore db conn-uri --superuser` + `psql`.
    - The encore-auth skill's cookie example is clumsier than the typed `Cookie<"name">`.
    - The skills don't mention that auth handlers bypass middleware.
  - Change 05: tooling not needed.

## 8. Builder timeline (transcript `d9a8e1fc-…jsonl`, one session, claude-opus-5-5)

Times are IST. The session started at 15:25:35 with the launch prompt. Encore's tooling was committed at 15:24:55 (db2f2ef), before the session. Output tokens are split at each code commit.

| Change | Window | Code commit | Progress commit | Wall | Output tokens |
|---|---|---|---|---|---|
| 02 | 15:25:35 → | 17a79e2 15:50:03 | 04c2b13 15:50:25 | 24.8 min | 82,807 |
| 03 | 15:50:25 → | 90d77fa 16:23:44 | 2b6d79d 16:24:03 | 33.6 min | 84,907 |
| 04 | 16:24:03 → | 7916844 16:54:56 | b971463 16:55:16 | 31.2 min | 102,263 |
| 05 | 16:55:16 → | 848df8d 17:11:16 | ebc9e7c 17:11:30 | 16.2 min | 63,098 |
| report | 17:11:30 → 17:12:01 | | | | 3,602 |

- **Total output: 336,677 tokens.** First and only "ready" report at 17:12, **106 min** after launch.
- **Owner messages:** the launch prompt only. At 15:45:46 there is an automatic "The app was quit while you were working" resume, with a killed background `encore run`.
- **Coordinator messages:** one, at 16:34:50 during change 04, on the owner's behalf: production hardening deferred, and "merge impl/encore". It arrived as an interruption. The merge was refused by the permission check. No other guidance during the build.

## 9. Cleanup

- Stopped: the `npm run serve` server, the dev server and Vite, and both upgrade servers. No listener remained on my ports.
- Removed the Encore containers and volumes created by this run: apps `b2hp4` (default, e2e, test) and `ki6og` (default). The Docker container and volume lists match the snapshot taken before the run.
- Dropped `todo_encore_t_v05up`. The remaining `todo_encore*` databases are `todo_encore` and `todo_encore_dev`.
- The scratch clones remain in the scratchpad, each with a clean `git status`.
