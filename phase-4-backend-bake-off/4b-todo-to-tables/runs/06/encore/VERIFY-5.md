# Encore change 06 (App layout and look): fifth check, F7

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **61008b3** ("Progress: F7"). Confirmed on the branch ref and in the clone. The fix is **0afc01f** ("Don't recreate a deleted todo from a resent add (F7)").
  - It adds migration 6 (`deleted_todo_keys`), a check in `POST /todos`, a delete that keeps the add key, the contract's 404, and the card's "Add it again".
  - Tests: one server test and two browser tests.
- Previous rounds: [VERIFY.md](VERIFY.md) through [VERIFY-4.md](VERIFY-4.md). Round 4 left F7 open (Retry recreated a todo someone else deleted) and one test gap (nothing pinned "my own lost correction, then a different title").
- Fresh clone: `scratchpad/verify-encore-06e` (it did not exist before). Nothing was built beforehand, and it was removed at the end with a clean status. Encore local app id **`vkyeg`**.
- Safety: the same as rounds 1–4.
  - OS-picked API port 57185.
  - The previews on 8101, 8103 and 8113 were untouched, as was the shared Encore daemon.
  - A new Docker, DB and port snapshot was taken first. `todo_encore` was only read.
- Browser: Playwright 1.63 + Chromium, controls found by role and exact name, axe with wcag2a/aa, 21a/aa and 22aa.
  - New script: `scratchpad/v6i/f7.mjs` (12 checks, logging every POST/PATCH with its key and response).
  - Earlier scripts re-run: `f6`, `f6b`, `card`, `v06`, `v06b`, `reg`, `proj2`, `back2`.

## Verdict: **ACCEPT**

F7 is fixed and the test gap is closed. The contract lists the new 404 and is still valid. F1–F6 and 01–06 still hold. No FAIL remains; the UX points from earlier rounds are the owner's call and are listed at the end.

## Real database, read only (the builder migrated it 5 → 6)

| | Before this round (end of round 4) | Now |
|---|---|---|
| `schema_migrations` | 5, not dirty | **6**, not dirty |
| tables | 6 | 7 (+ `deleted_todo_keys (create_key text PK, deleted_at timestamptz)`, **0 rows**) |
| todos | 4, max id 5, row checksum `a9298ae8…` | 4, max id 5, **same checksum** |
| projects / stars | 0 / 0 | 0 / 0 (same checksums) |
| users / sessions | 1 / 1 (user checksum `e3446d64…`) | 1 / 1, same checksum |

- The builder's claim holds: the data is byte-identical, and the only change is the empty new table.
- Nothing changed during this check (checksums identical before and after).
- `todo_encore_dev` still has no tables.

## F7: fixed

Two users, Ann and Sam. "Dropped" means the request reached the server and its reply was aborted.

| # | Case | Requests (Ann) | Server | Ann sees |
|---|---|---|---|---|
| 1 | **Unchanged card; Sam deletes; Retry** | POST (same key) → **404 "That todo was deleted."** | nothing recreated | alert "Someone deleted this todo after it was added. Your text is kept; it won't be added again unless you choose to." + **Add it again** (focused). Retry is disabled; the text is kept |
| 1′ | …**Add it again** | POST with a **new key** → 200 #2 | exactly one new todo | "Saved.", the card closes |
| 2 | **Corrected card** (title + High); Sam deletes; Retry | POST → 404 | nothing recreated | same message; the corrected title and High are kept |
| 2′ | …Add it again | POST new key, the corrected title, high → 200 | one todo, as corrected | |
| 3 | Add it again whose **reply is dropped**, then Retry | POST K′ → dropped (made #6); POST K′ again → 200 #6 | **one** (#6) | "Not saved…" with Retry, then "Saved." |
| 3b | Add it again that **never reached** the server, then Retry | POST K′ aborted; POST K′ → 200 | one | |
| 3c | Add it again **double-clicked**, plus Enter and Retry, while its POST is held 1.5 s | one POST | one | |
| 4 | Add it again dropped, then **Sam deletes the new one too**, then Retry | POST K′ → 404 | nothing recreated | the deleted message and Add it again, again |
| 5 | Correction landed (reply lost), then Sam deletes, then Retry | PATCH (same key) → 404 | nothing recreated | deleted message; "…fixed" kept |
| 6 | After the deleted message, Ann edits the card, then Add it again | POST new key, the edited title | one, as edited | |
| 7 | A deleted-state card left alone | — | the add box still adds a separate todo | the card waits; Add it again later makes one more |
| — | After reload the list equals the server (all 10 D cases); round 4's 7/7b now show the deleted message (`f6b`) | | | PASS |

- No path duplicates, loses text, or silently undoes Sam's delete.
- axe (2.2 tags) on the card in its "deleted" state: desktop and phone 390 (touch), light and dark, **0 violations**; phone overflow 0.
- Screenshots: `scratchpad/screens-encore-06e/card-deleted-{light,dark}.png`, `card-deleted-phone-{light,dark}.png`.

**Over HTTP (curl):**
- `POST /todos` with key K → 200 #27. Same K again (live) → 200 #27.
- `DELETE /todos/27`, then K again → **404** `{"code":"not_found","message":"That todo was deleted."}`, with the same or a different body.
- Keyless adds and deletes are unaffected. No session → 401.
- 0 `internal` errors and 0 contract complaints in the server log.

## The contract

- `GET /openapi.json` is JSON-equal to the committed `todo/contract/openapi.json`: OpenAPI **3.1.0**, info version 6.
- `POST /todos` responses are now 200, 400, 401, **404**, 500, 503. The 404's description says a deleted todo's `Idempotency-Key` isn't added again.
- **Valid:** `openapi-spec-validator` OK; `@hyperjump/json-schema` against `https://spec.openapis.org/oas/3.1/schema` and `…/schema-base`, both valid. `npm run check` says "contract is up to date".
- `/ready` reports `schemaVersion: 6`.

## The new tests, sabotaged (scratch clone, restored and rebuilt)

| Sabotage | Tests | Result |
|---|---|---|
| the server never checks `deleted_todo_keys` (`todo/todo.ts`) | server "Resending an add after its todo was deleted doesn't recreate it"; browser "Someone deleted the unsaved todo: Retry doesn't recreate it, and I can add it again" | **caught** by both (unit: 1 failed / 6 passed; e2e: 1 failed) |
| the card's "my own lost correction" recognition switched off (**survived in round 4**) | "A lost correction, then a different title: Retry saves it on top of mine" | **caught**. The gap is closed |

`git status --porcelain` was 0 after both.

## README from a fresh clone

| Step | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 3 s | |
| `npx playwright install chromium` | 0 | 0 s | |
| `npm run build` | 0 | 5 s | |
| `npm run check` | 0 | 5 s | contract up to date |
| `encore test` | 0 | 6 s | **43 passed** |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 1 s | **4 passed** |
| `npm run test:e2e` | 0 | 86 s | **120 passed** |
| `API_PORT=57185 npm run serve` | running | — | `/ready` `{"ready":true,"schemaVersion":6}` |

The builder's counts are confirmed. The checkout stayed clean. SIGTERM freed the port in 0.09 s.

## F1–F6 and 01–06 spot checks

- **F5:** axe 0 with a pending card and with a conflict card, desktop and phone, light and dark. Reason text: light `oklch(0.577 0.245 27.3)` on white, dark `oklch(0.704 0.191 22.2)` on `oklch(0.205 0 0)`.
- **F6** (`f6` + `f6b`, all requested cases):
  - unchanged card with Sam's rename → Sam's stays;
  - corrected card → a conflict with Sam's title, then Save mine anyway → Ann's v3;
  - a lost correction → one "Saved.", and a retyped title goes on top of mine;
  - a conflict whose own reply is lost → the conflict still shows;
  - a lost Save mine anyway → saved once, and if Sam renames again first → a new conflict;
  - a delayed double click → one change; a priority-only correction → a conflict.
  - The failures in `f6.mjs` 5–7b are its known leftover-card artefact; `f6b` re-runs them from a clean page and passes 4/4.
- **F4** (`card.mjs` 17/19; the 2 failures are its own selectors, as before): a failed correction keeps the text with Retry; a 201-character correction names the rule; a different todo while one is pending → separate; the list equals the server after reload; axe 0 with a card.
- **F1:** every focus path passes in `v06b` (moves, failed moves, tab close, the sign-in paths).
- **F2:** axe 0 on project Home, light and dark (`proj2`).
- **F3:** Back after a delete and after a stale link, and reload after a redirect (`back2`).
- **01–05** (`reg.mjs`): **11/11**.
- **06 scenarios:** pass again (`v06`, `v06b`). The failures left are the same script faults recorded since round 1, plus the round-3 design change (lost text lives in the card, not the add box).

## UX points still open (owner's call; not FAILs)

1. A pending add isn't listed until Retry. A card made in a project doesn't name its project, is hidden on the Projects page, and is lost on reload.
2. Select boxes are always visible on touch screens (gap 25).
3. The account button is named "Account" (gap 23).
4. Tab skips Select; Shift+Tab from Done reaches it.
5. Layout against the prototype: a centred content column, a blank status line, two-line rows (four on a phone).
6. #17: counts show 0 and filters show no numbers while loading or after a failure.
7. Encore's parser text in `internal_message` on 400/404 (change 01's O3).

## Timeline (+0530)

| Event | Time |
|---|---|
| Round 4 recorded (8127464) | about 22:42 |
| **0afc01f** F7 fix | 22:21:59 (the builder began before round 4 was committed) |
| **61008b3** progress | 22:24:40 |
| This check | about 22:43–23:25 |

## Cleanup

- Stopped my `encore run` (57185 free); no clone process is left.
- `encore namespace delete e2e` for `vkyeg`. Removed containers `sqldb-vkyeg-{default,test-default}-…`, the named volume, and the e2e container's anonymous volume (it was in the mount list recorded before removal).
- `docker ps -a`, the volume list and the network list are **identical** to this round's before-snapshot.
- Host databases are only `todo_encore` and `todo_encore_dev`; both were only read.
- The one new listener is another session's Elysia server.
- The clone was removed.
