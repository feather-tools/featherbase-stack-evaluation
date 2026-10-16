# Encore change 06 (App layout and look): third check, the "Unsaved todo" card

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **6ddbfac** ("Progress: F4"). Confirmed on the branch ref and in the clone. The fix is **a97032c** ("Keep a lost add as an Unsaved todo card with its own Retry (F4)"). It touches only `src/`, `e2e/` and docs, so the server is unchanged.
- Previous rounds: [VERIFY.md](VERIFY.md) (F1–F3) and [VERIFY-2.md](VERIFY-2.md) (F1–F3 fixed; F4: a failed correction after a lost add threw away the typed text).
- Fresh clone: `scratchpad/verify-encore-06c` (it did not exist before). Nothing was built beforehand, and it was removed at the end with a clean status. Encore local app id **`8pequ`**.
- Safety: the same as rounds 1 and 2.
  - OS-picked ports: API 62031, Vite 52612.
  - The previews on 8101, 8103 and 8113 were untouched, as was the shared Encore daemon.
  - A new Docker, DB and port snapshot was taken before starting.
- Browser: Playwright 1.63 + Chromium, controls found by role and exact name, axe with wcag2a/aa, 21a/aa and 22aa.
  - New scripts in `scratchpad/v6g/`: `card.mjs` (19 checks), `two2.mjs`, `conflict.mjs`, `dbg3.mjs`, `proj.mjs`.
  - Round 1–2 scripts re-run unchanged: `v06`, `v06b`, `v06c`, `v06d`, `reg`, `back2`, `dev`.

## Verdict: **NOT YET**, two new FAILs, both in the new card

F4 is fixed. The changed lost-add tests are not weakened. F1–F3 and 01–05 still hold. But the card adds two defects.

### F5: the card's error text fails colour contrast in light mode (WCAG 1.4.3, axe `color-contrast`)

The reason line inside the card (`#unsaved-<n>-error > span`, for example "Not saved: couldn't reach the server.") is `#e7000b` on the card's tint `#fef2f3` (`bg-destructive/5`). That is **4.36:1** for 14 px text, below 4.5:1.
- axe (2.2 tags) reports 1 node on desktop light with one card, on phone 390 light, and on phone light with the menu open.
- Dark mode has 0 violations, on desktop and phone.
- The same red on the plain background passes (a normal add refusal gives axe 0), so it's the tint that pushes it under.
- The builder's axe test has no screen with a card on it, so it can't see this.

Fix: a darker text colour inside the card, or no tint behind the text.

### F6: the card's Retry can't tell its own saves from someone else's (04 *Competing edits are caught*: "my save MUST NOT silently overwrite theirs")

Retry resends the add's key, and the server answers with the todo **as it is now**. The client then PATCHes that todo to the card's title and priority, **at its current version**. So:

1. **It silently overwrites another person's change.** Ann adds a todo and the reply is dropped, so the card appears. Sam renames the todo to "… by Sam" (v2). Ann presses Retry:
   - the resend is answered 200 with Sam's row (v2);
   - `PATCH {"title":"…","version":2}` → 200 v3;
   - the server has Ann's title, "Last changed by" Ann, status "Saved.", the card closes, and no conflict is shown.

   This happens **even when Ann changed nothing on the card**: Sam's rename is undone without a word (`conflict.mjs`, two cases).
2. **It blames someone else for its own save.** A correction that reaches the server but whose reply is lost is followed by Retry:
   - the card says "Someone else changed this todo, so your correction wasn't saved.";
   - the server in fact has *my* correction (v2), and nobody else touched it;
   - a second Retry then says "Saved." and closes the card (`card.mjs` C3).

   Both statements in the message are false. This is the same class as the false "Saved." that was a FAIL in the 03–05 round.

The rename editor already solves both problems. It keeps its unconfirmed attempts, treats a 409 as its own only when the current title is one of them and the version is one higher, and otherwise shows the other person's version with "Save mine anyway". The card needs the same: correct only from the version it made, and show a real conflict. No test covers either case. Case 1 needs just one lost reply plus someone else's edit, so the owner may still weigh it against how rare that is.

## F4 and the pending add: re-probed

| Case (reply dropped with `route.fetch()` + `abort`, unless stated) | Server | Card / UI |
|---|---|---|
| Lost add | 1 todo, v1 | card "Unsaved todo" with the title, priority, "This todo may not have been saved. Retry saves it once, as it is here.", the alert "Not saved: couldn't reach the server.", and Retry. Focus → "Unsaved todo title". The add box is empty. Retry → 1 todo, the card closes, focus → New todo title |
| **Correction fails** (PATCH dropped) | 1 todo, **old** title, v1 | **text kept**, same alert, Retry shown, focus on the card title. The list shows the old title (it matches the server). A later Retry → the corrected title, v2, one todo. **F4 fixed** |
| **201-character correction** | 1 todo, unchanged | "Titles can be at most 200 characters.", `aria-invalid`, **the 201 characters kept**, Retry shown. Fixing it and pressing Retry → saved, one todo. **F4 fixed** |
| Never reached the server, edit title + High, Retry | 1 todo, as edited, high, v2 | |
| **A different todo added while one is pending** | 2 todos (the pending one exists already) | the new one is a separate todo; the card waits, and Retry saves it once (no third) |
| Delayed 1.5 s, then dropped; a second title typed and Enter pressed during the wait | the first todo only | the Enter was ignored (busy); the second title stays in the box; the first goes to a card. Enter then adds the second; Retry saves the first → 2 in total |
| Retry clicked 3× and Enter while the resend is held 1.5 s | 1 todo | one request's worth |
| Two lost adds | 2 todos | two cards, each with its own Retry; each saves once |
| Lost in project Home, then viewed from My tasks | 1 todo, in Home | the card shows in My tasks too, without naming its project (U2); Retry puts it in Home |
| Card title emptied | — | Retry disabled; Enter does nothing; focus stays in the card field |
| Correction reply lost, then Retry | 1 todo, corrected | **F6** (false "Someone else changed…"; the second Retry is fine) |
| Someone else renames it, then Retry | overwritten | **F6** |
| After reload, the list equals the server for all 19 card cases | — | PASS |

## The changed lost-add tests: not weakened

`git diff f3b29a4 6ddbfac -- e2e/editing.spec.ts`:
- **"The reply is lost".**
  - Before: the alert text, the add reached the server once, the server has exactly `["Buy milk"]`; Retry → one row, no alert, focus on New todo title, the server still has exactly one.
  - Now: all of that, scoped to the card, **plus** that the card holds "Buy milk" (nothing lost) and that the card is gone after Retry.
  - The old test unrouted before Retry; the new helper loses only the first POST. That is equivalent.
- **"… press Enter again: one todo".** The Enter now goes to the card field (where focus lands, which is also asserted) rather than the add box, because the lost text now lives in the card. It still asserts one row, "Saved.", and the server has exactly `["Buy milk"]`.
- **"… changing the title / the priority …".** The edit is made in the card; the assertions are unchanged (one row with the corrected value, "Saved.", the server exactly as corrected, and the same after reload).
- **Three new tests:** a failed correction keeps the text and Retry, and a later Retry → one; a rule-breaking correction names the rule and keeps the text; a different todo added meanwhile → two todos, and the card waits.

Change 04's three points are all still asserted: one todo, nothing lost, Retry available. What is **not** tested is F6 (someone else's change, and a lost correction reply) and F5 (axe with a card on screen).

Break-the-behaviour on the card (scratch clone, restored and rebuilt each time):

| Sabotage | Result |
|---|---|
| the card is removed when its retry fails | **caught** by the two new F4 tests |
| the rule message replaced by a generic "Not saved." | **caught** by "…says which rule and keeps the text" |

## Card accessibility

- Names: `group` "Unsaved todo", textbox "Unsaved todo title", combobox "Unsaved todo priority", button "Retry". With two cards, each Retry is scoped to its own group.
- The field has `aria-describedby="unsaved-<n>-error"` pointing at the reason, and `aria-invalid="true"` while there is an error. There is one `role="alert"` on the page.
- Tab order inside the card: title → priority → Retry.
- Focus: → the card title after a loss or a failed retry; → New todo title after a successful Retry.
- axe (2.2 tags):
  - desktop dark 0; phone 390 dark 0 (page and menu);
  - desktop light **F5**; phone light **F5** (page and menu).
  - Phone overflow 0.
- *Observation:* the reason alert lives in the single feedback slot, so anything newer (for example another add's "Saved.") removes it and its `aria-invalid`. The card's own sentence ("may not have been saved") stays.

## 1. README from a fresh clone

| Step | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 3 s | |
| `npx playwright install chromium` | 0 | 1 s | |
| `npm run build` | 0 | 4 s | |
| `npm run check` | 0 | 5 s | contract up to date |
| `encore test` | 0 | 6 s | **42 passed** |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 1 s | **4 passed** |
| `npm run test:e2e` | 0 | 81 s | **115 passed** (the builder's count) |
| `API_PORT=62031 npm run serve` | running | ~3 s | `/ready` `{"ready":true,"schemaVersion":5}` |

- `git status --porcelain` was 0 after every step and after both sabotages.
- The dev UI works (sign in, add, dark, reload keeps the view and theme; only the expected 401s in the console).
- SIGTERM freed the port in 0.09 s; the restart kept all 77 todos.

## 2. F1–F3 and 01–06 spot checks

- **F1:** all paths hold (`v06b`, `v06`):
  - Move to by keyboard, whether the row leaves the view or stays → Task actions;
  - Move selected → New todo title; the last task moved out → New todo title;
  - a failed Move to → its Task actions; a failed Move selected → Move selected to;
  - tab close → the next tab's ✕, and the last → New todo title;
  - sign-in onto Projects → New project; onto a project, by keyboard, and sign-up → New todo title;
  - keyboard Delete from the menu → the next row's Task actions (re-checked in isolation; `v06`'s one BODY there came from its own earlier pointer-race steps).
- **F2:** stars and tab ✕ are 24×24. axe 0 on My tasks, All tasks, Projects, a project (Errands), a selection, the account menu and the actions menu, in light and dark; phone page and menu 0 in both themes.
- **F3:** after deleting a project, Back → Projects → All tasks → My tasks → out. A stale link → Projects, and Back leaves. Reload after the redirect stays on Projects.
- **01–05** (`reg.mjs`): 10/11 plus the 11th re-run on a uniquely named project (`proj.mjs`), so 11/11:
  - wrong password; add by keyboard; priority before add; "Last changed by"; Done under Open;
  - competing edits in the rename editor; the 201-character refusal; Escape;
  - refusing to delete a busy project; empty project; lost rename then a new title; focus outline.
- **06 scenarios** (`v06`, `v06b`): all pass again. The `v06` failures are the same known script faults as rounds 1–2, and `v06b` re-does them.
  - Two `v06b` lost-add checks "fail" by design: after a loss the text moves into the card, so pressing Enter in the now-empty add box does nothing. The todo exists on the server but isn't listed until Retry, while the card says it may not have been saved.
  - The failures in `v06c` and `reg` were my test data: the card script created more projects named "Home". They were re-run on "Errands" and pass.

## 3. UX points (owner's call)

1. A pending add isn't listed even though it usually exists on the server; the card stands in for it until Retry.
2. A card made in a project shows in every list view without saying which project it will go to.
3. The card isn't shown on the Projects page; it returns with the list views, and is lost on reload (a saved todo then appears normally).
4. Unchanged from earlier rounds: select boxes on touch, the "Account" name, and the layout against the prototype.

## 4. Real databases (read only)

`todo_encore`: migration 5, not dirty, 4 todos, 0 projects, 1 user, 1 session, 0 stars. Checksums are identical before and after this run, and the same as at the end of round 2. `todo_encore_dev` has no tables. Neither was written.

## 5. Timeline (+0530)

| Event | Time |
|---|---|
| Round 2 recorded (b95312f) | about 21:22 |
| **a97032c** card | 21:30:38 |
| **6ddbfac** progress | 21:32:32 |
| This check | about 21:33–22:05 |

## 6. Cleanup

- Stopped my `encore run` (62031) and Vite (52612); both ports are free, and no clone process is left.
- `encore namespace delete e2e` for `8pequ`. Removed containers `sqldb-8pequ-{default,test-default}-…`, their named volume, and the e2e container's anonymous volume (it was in the mount list I recorded before removing anything).
- `docker ps -a`, the volume list and the network list are **identical** to this round's before-snapshot.
- Host databases are only `todo_encore` and `todo_encore_dev`.
- The one port-list change is another session's Elysia server (`bun src/server/index.ts`).
- The clone was removed. Screenshots are in `scratchpad/screens-encore-06c/`: `card-desktop-{light,dark}.png`, `card-phone-{light,dark}.png`, `card-light.png`, `two-cards-light.png`, and the round-1 set re-taken.
