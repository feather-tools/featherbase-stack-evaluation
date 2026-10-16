# Encore change 06 (App layout and look): fourth check, F5 and F6

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **9e2fdeb** ("Progress: F5, F6"). Confirmed on the branch ref and in the clone. The fix is **b2147fe** ("Unsaved todo card: correct only my own version; readable error"). It touches only `src/Workspace.tsx`, the tests and design docs; the server is unchanged.
- Previous rounds: [VERIFY.md](VERIFY.md), [VERIFY-2.md](VERIFY-2.md), [VERIFY-3.md](VERIFY-3.md) (F5: card error contrast 4.36:1; F6: the card's Retry overwrote someone else's change and blamed others for its own lost correction).
- Fresh clone: `scratchpad/verify-encore-06d` (it did not exist before). Nothing was built beforehand, and it was removed at the end with a clean status. Encore local app id **`h6iye`**.
- Safety: the same as rounds 1–3.
  - OS-picked API port 51316.
  - The previews on 8101, 8103 and 8113 were untouched, as was the shared Encore daemon.
  - A new Docker, DB and port snapshot was taken before starting.
- Browser: Playwright 1.63 + Chromium, controls found by role and exact name, axe with wcag2a/aa, 21a/aa and 22aa.
  - New scripts in `scratchpad/v6h/`: `f6.mjs`, `f6b.mjs`, `del.mjs`. Each logs every POST/PATCH with its body, idempotency key and response.
  - Earlier scripts re-run: `v06`, `v06b`, `reg`, `back2`, `card` (round 3's 19 card checks), `proj2`.

## Verdict: **NOT YET**, one FAIL left

F5 and F6 are fixed. Every requested F6 case behaves correctly with two users and dropped or delayed replies. Probing the neighbouring case, someone *deleting* the pending todo, found one FAIL. It already existed in round 3 (the resend logic is unchanged), but was not probed then.

### F7: Retry on a card recreates a todo someone else deleted (04 *Competing edits are caught*, scenario *Someone deleted it*: "I'm told it no longer exists, my text is kept, and it isn't recreated")

Ann adds a todo and the reply is dropped, so the card appears. The add *was* saved as #37. Sam deletes #37. Ann presses Retry:
- the resend (`POST /todos`, same idempotency key) answers 200 with a **new todo #38**, same title, created by Ann, v1;
- Ann sees "Saved.", no message, and the card closes;
- Sam's list shows it again after reload.

With a corrected card, the same thing happens: #39 deleted → #40 created and then corrected to Ann's title (v2).

Why: the add's key is stored on the todo row (`create_key`), so once the row is deleted, the server no longer recognises the key and makes a new todo. The client has a `gone` branch, but the resend never reaches it because the server answers 200. The result is the delete counterpart of F6: Sam's delete is silently undone.

Arguing the other way: from Ann's side the todo was never confirmed ("This todo may not have been saved"), so re-adding it isn't absurd. But Sam's deliberate delete is reversed without either person being told, and the spec says a deleted todo "isn't recreated". The owner may rule it an edge case.

Fix options:
- Keep the add keys after a delete (a small keys table, or a tombstone), so a resend answers 404 and the card says "That todo no longer exists", keeping the text.
- Or have the client remember the made todo's id (it learns it from the 200) and treat its absence as "gone".

## F5: fixed

- The card now has the plain card background with a red left edge (`bg-card border-l-4 border-l-destructive`).
- Reason text measured on the phone: light `oklch(0.577 0.245 27.3)` on `oklch(1 0 0)`, dark `oklch(0.704 0.191 22.2)` on `oklch(0.205 0 0)`.
- axe (2.2 tags) finds **0 violations** in every state checked:
  - desktop, light and dark: a card with its reason, and a card with the conflict and "Save mine anyway";
  - phone 390 with touch, light and dark: the card, and the menu open;
  - round 3's card checks re-run (`card.mjs`): desktop light/dark 0, phone light/dark 0.
- The builder's axe test now includes a pending card in light and dark.
- Screenshots are in `scratchpad/screens-encore-06d/`: `card-{light,dark}.png`, `card-conflict-{light,dark}.png`, `card-phone-{light,dark}.png`.

## F6: fixed (every requested case, with the requests as sent)

Two users, Ann and Sam, in separate browsers. "Dropped" means the request reached the server and its reply was aborted.

| # | Case | Requests (Ann) | Server at the end | Ann sees |
|---|---|---|---|---|
| 1 | **Unchanged card; Sam renames; Ann presses Retry** | POST (same key) → 200 "…by Sam" v2. **No PATCH** | "…by Sam", v2, by Sam | "Saved.", the card closes, the list shows Sam's title |
| 2 | **Corrected card; Sam renames; Retry** | POST → Sam's v2; PATCH at **v1** → **409** | "…by Sam" v2 (not overwritten) | alert "Someone else changed this todo after it was added. Their title: “…by Sam”" + **Save mine anyway** (focused). Retry is disabled; Ann's text is kept; the list shows Sam's |
| 2′ | …then **Save mine anyway** | PATCH at v2 (new key) → 200 | "…by Ann" v3, by Ann | "Saved.", the card closes |
| 3 | **Correction landed, reply lost; Retry** | PATCH v1 key K → dropped (server v2 = mine); Retry: PATCH v1 **same key K** → 200 v2 | "…fixed" v2, one change | first "Not saved: couldn't reach the server." with the text kept; then **"Saved."**, no conflict |
| 3b | Correction landed, reply lost; Ann retypes a new title; Retry | PATCH "two" v1 → 409 (current = my lost "one", v2) → recognised as mine → PATCH v2 → 200 | "…two" v3 | "Saved.", no conflict |
| 4a | **A conflict whose own reply is lost**: Sam renames; Ann's correcting PATCH reaches the server but the reply is dropped; Retry | PATCH v1 → dropped (the server refused it: still Sam's); Retry: PATCH v1 same key → 409 | "…by Sam" v2 | "Not saved…" with the text kept, then the conflict with Save mine anyway; Save mine anyway → "…by Ann" v3 |
| 4b | **Save mine anyway's own reply lost**; Retry | PATCH v2 key K2 → dropped (server v3 = mine); Retry: PATCH v2 **same K2** → 200 v3 | "…by Ann" v3, one change | "Not saved…", text kept, focus on the card title, then "Saved." |
| 4c | 4b, then **Sam renames again** before Ann's Retry | PATCH v2 same K2 → **409** | "…Sam again" v4 (not overwritten) | a new conflict showing "…Sam again" |
| 5 | Delayed: Save mine anyway double-clicked and Retry clicked while the PATCH is held 1.5 s | one PATCH | "…by Ann" v3 | the card closes |
| 6 | Priority-only correction (High); Sam renames; Retry, then Save mine anyway | PATCH v1 → 409; then v2 → 200 | Sam's until chosen, then Ann's title + high v3 | the conflict first |
| — | After reload, the list equals the server for every case | | | PASS |

- **No duplicates:** every case ends with exactly one todo per intended add.
- **No lost text:** after every failure or conflict the card still holds Ann's edit.
- **No silent overwrite** of another person's *rename*: every overwrite goes through "Save mine anyway".
- The one silent undo is Sam's **delete** (F7).

**The builder's new tests:**
- "Retrying an unsaved todo I didn't change keeps someone else's later rename";
- "Someone renamed the unsaved todo I corrected: I see their title and can save mine anyway";
- "A correction whose reply was lost is recognised as mine on Retry".

Break-the-behaviour on them:

| Sabotage | Result |
|---|---|
| an unchanged card corrects anyway (it PATCHes Sam's row) | **caught** by "…keeps someone else's later rename" |
| the "my own lost correction" recognition switched off | **survived**: all 3 pass. Their lost-correction test retries the *same* title, which the server settles through the idempotency key alone. Only a *retyped* title after a lost correction (case 3b) uses that branch. It works (3b passes), but no test pins it |

Nothing tests someone deleting the pending todo (F7).

## F1–F4 and 01–06 spot checks

- **F1** (`v06b`, `v06`):
  - keyboard Move to (the row leaves or stays), Move selected, the last task moved out;
  - failed Move to → Task actions; failed Move selected → Move selected to;
  - tab close → the next ✕, then New todo title;
  - sign-in onto Projects → New project; the other sign-in paths → New todo title.

  All pass. `v06`'s remaining failures are the same script faults as rounds 1–3 (pointer races, my wrong count expectations, a missing import); the keyboard Delete → next row's Task actions was re-confirmed in round 3.
- **F2:** stars and tab ✕ are 24×24; axe 0 on every page, including project Home (#2), light and dark (`proj2`).
- **F3:** after deleting a project, Back → Projects → All tasks → My tasks → out. A stale link redirects without trapping Back; reload stays on Projects (`back2`).
- **F4** (`card.mjs`, 17/19; the 2 failures are my script's own selectors, as in round 3): a failed correction keeps the text with Retry; a 201-character correction names the rule and keeps the text; a different todo while one is pending → a separate todo; delayed and doubled Retries → one todo; the list equals the server after reload.
- **01–05** (`reg.mjs`): **11/11**.
- **06 scenarios:** all pass again (`v06`, `v06b`). The two `v06b` lost-add "failures" are the round-3 design change (the lost text lives in the card, not the add box).
- **README in order:**

  | Step | Exit | Time | Result |
  |---|---|---|---|
  | `npm ci` | 0 | 4 s | |
  | `npx playwright install chromium` | 0 | 1 s | |
  | `npm run build` | 0 | 4 s | |
  | `npm run check` | 0 | 5 s | |
  | `encore test` | 0 | 7 s | **42 passed** |
  | `npm run test:migrate` | 0 | 1 s | **4 passed** |
  | `npm run test:e2e` | 0 | 85 s | **118 passed** (the builder's count) |

  `git status --porcelain` was 0 throughout and after both sabotages. SIGTERM freed the port in 0.09 s.

## Real databases (read only)

`todo_encore`: migration 5, not dirty, 4 todos, 0 projects, 1 user, 1 session, 0 stars. Checksums are identical before and after, and the same as at the end of round 3. `todo_encore_dev` has no tables. Neither was written.

## Timeline (+0530)

| Event | Time |
|---|---|
| Round 3 recorded (75871df) | about 22:06 |
| **b2147fe** fix | 21:53:07 (the builder had started before round 3 was committed) |
| **9e2fdeb** progress | 21:55:52 |
| This check | about 22:08–22:40 |

## Cleanup

- Stopped my `encore run` (51316 free); no clone process is left.
- `encore namespace delete e2e` for `h6iye`. Removed containers `sqldb-h6iye-{default,test-default}-…`, the named volume, and the e2e container's anonymous volume (it was in the mount list I recorded before removing anything).
- `docker ps -a`, the volume list and the network list are **identical** to this round's before-snapshot.
- Host databases are only `todo_encore` and `todo_encore_dev`.
- The port-list changes are other sessions' Adonis and Elysia servers.
- The clone was removed.
