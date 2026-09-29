# Encore change 06 (App layout and look): re-verification after the feedback round

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **f3b29a4** ("Progress: change 06 verifier findings"). Confirmed on the branch ref and in the clone. The fix is **ab77e5d**. It touches only browser code, tests, docs and the README; nothing under `todo/`, so the server is unchanged.
- Previous round: [VERIFY.md](VERIFY.md) (HEAD c03109e, NOT YET: F1 focus on BODY, F2 sidebar star target size, F3 Back trapped), plus UX point 7 (lost add then an edit made 2 todos).
- Fresh clone: `scratchpad/verify-encore-06b` (it did not exist before). Nothing was built beforehand, and it was removed at the end with a clean status. Encore local app id **`4m5qe`**.
- Environment and safety: the same as round 1 (Node 24.12.0, Encore 1.58.6, `DOCKER_CONFIG=secrets/docker-anon`, the shared daemon untouched, the admin login used only for `test:migrate` and read-only snapshots).
  - Ports were OS-picked: API **57889**, Vite **49914**.
  - The previews on 8101, 8103 and 8113 were never touched.
  - A new Docker, DB and port snapshot was taken before starting, because another session had added app `k589i`'s volumes since round 1.
- Browser: Playwright 1.63 + Chromium, controls found by role and exact name, axe with wcag2a/aa, 21a/aa and 22aa.
  - Round 1's scripts were re-run **unchanged** (`scratchpad/v6f/`: `v06`, `v06b`, `v06c`, `v06d`, `reg`, `dev`).
  - New scripts: `back2.mjs` and `lostedit.mjs`.
- Specs:
  - Changes 01–06 and `ENGINEERING.md` are identical to the canonical `spec/`.
  - The canonical spec has since revised 07 and replaced 08 with `08-change-tables`, `09-table-history` and `10-rebuild-on-tables`. The branch doesn't have them; Encore stops at 06 (D70), so that is out of scope.
  - The README's product table is now **identical** to the canonical one. Its links to 08–10 don't resolve in this repo, which the coordinator says is expected and not a FAIL.

## Verdict: **NOT YET**, one new small FAIL

F1, F2 and F3 are fixed, and so is the lost-add-then-edit duplicate. Each fix was confirmed in the browser and pinned by a new test, and I broke each one to check its test catches it. The remaining FAIL is new. It comes from this round's lost-add correction: when the correction can't be saved, the edited text is thrown away.

### F4 (new): after a lost add, a correction that fails discards what I typed (04 *Failed saves are kept*: "When a save fails, the app MUST tell me, keep what I typed, and let me retry without reloading")

The new code resends the lost add's key, then PATCHes the todo to what the box holds now. If that PATCH fails, `runAdd` still clears the box and shows a message with no Retry. The `setNewTitle(... === wanted.title ? "" : typed)` line runs whether or not the correction was saved.

| Case (the add's reply dropped with `route.fetch()` + `abort`) | Server | UI |
|---|---|---|
| Edit the title, press Enter, and the correcting PATCH fails (connection reset) | 1 todo with the **old** title, v1 | alert "Added “LE5-…”, but your change to it wasn't saved."; **box empty**, **no Retry**; the list shows the old title (it does match the server) |
| Edit the title to 201 characters, press Enter (only one failure needed) | 1 todo, old title, v1 | the same generic alert, not the title-rule message ("Titles can be at most 200 characters."); **box empty** |

The app does tell me, and nothing is duplicated or hidden. But "keep what I typed" and "let me retry" both fail. Without the lost reply, the same 201-character title is refused with the rule message and the text is kept. Fix: when the correction fails, keep the box's text, offer Retry (re-run the correction), and show the rule message for `invalid`. This is narrow and only appears after a lost reply, so the owner may rule it an observation.

### Previous FAILs

| # | Then | Now | Evidence (keyboard, settled 1.2 s + 0.3 s) |
|---|---|---|---|
| F1 | closing a tab → BODY | **fixed** | Unstar Errands → `Unstar Garden` (the next tab). The last tab → `New todo title`. By mouse → the next tab's ✕. New test: the last tab on the Projects page → New project |
| F1 | failed Move to → BODY | **fixed** | → that todo's `Task actions`, with "Not saved: couldn't reach the server." + Retry |
| F1 | failed Move selected to → BODY | **fixed** | → `Move selected to`, with the same alert. Retry then moves it |
| F1 | sign-in onto `#/projects` → BODY | **fixed** | → `New project`. Sign-in onto My tasks, onto a project, by Enter in Password, and sign-up by keyboard → `New todo title` |
| F2 | sidebar stars 20×20, axe `target-size` | **fixed** | stars and tab ✕ are now **24×24**. axe (2.2 tags): **0 violations** on My tasks, All tasks, Projects, Home, a selection active, the account menu and the actions menu, **light and dark**; phone 390 All tasks **0** and phone sheet open **0**, light and dark. The builder's axe test now uses `withTags([...,"wcag22aa"])` |
| F3 | Back trapped after a delete or a stale link | **fixed** | Delete "Gone…" from its view, then Back ×4 → Projects → All tasks → My tasks → `about:blank` (it left the app). Stale `#/projects/999999` → Projects; Back → All tasks → out. Reload after the redirect stays on Projects. Redirects now use `history.replaceState` |
| UX 7 | lost add, then edit → 2 todos, list shows 1 | **fixed** | see below |

**Lost add, then an edit (dropped replies):**

| Case | Server | UI |
|---|---|---|
| new title **and** High, Enter | 1: new title, high, v2 | the same 1 row, "Saved.", focus on New todo title |
| edit, then **Retry** | 1, edited, v2 | matches |
| the add never reached the server, edit, Enter | 1, edited | matches |
| lost in My tasks, then Enter from project Home | 1, now in Home | shown in Home |
| priority only / title only (round 1's cases) | 1 (`high`) / 1 (`[0,1]`) | matches |
| plain Enter, Retry, two losses, 2 s delay with Enter ×3, same-tick double submit, view switch | 1 each | round 1's 8 cases, all still pass |
| a completely different todo ("…call mom" after a lost "…milk") | the first todo becomes "call mom" (one todo); re-adding "milk" makes a second | see U2 |
| correction fails / 201 characters | — | **F4** |
| after reload, the list equals the server for all 8 LE cases | — | PASS |

## 1. README from a fresh clone

| Step | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 3 s | |
| `npx playwright install chromium` | 0 | 1 s | |
| `npm run build` | 0 | 4 s | |
| `npm run check` | 0 | 5 s | "contract is up to date" |
| `encore test` | 0 | 6 s | **42 passed** |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 2 s | **4 passed** |
| `npm run test:e2e` | 0 | 80 s | **112 passed** (102 → 112) |
| `API_PORT=57889 npm run serve` | running | ~3 s | `/ready` `{"schemaVersion":5,"ready":true}` |

- The builder's counts are confirmed: 42 / 4 / 112.
- `git status --porcelain` was 0 after every step and after each sabotage was restored and rebuilt.
- **Dev:** `npm run dev` on 49914. Sign in → add → Dark → Projects → reload: still on Projects, still dark, styled. The only console errors were the expected 401s.
- **Stop and restart:** SIGTERM freed the port in **0.06 s**. After a restart on the same port, all 52 todos were still there.

## 2. Change 06 and regressions 01–05 (round-1 scripts re-run unchanged)

- `v06.mjs`: 42/50. The 8 failures are the same script faults as round 1: my own wrong count expectations, the initials expectation ("SC" is right by the rule), menu walks racing the mouse pointer, a missing import, and a reduced-motion probe run on the sign-in page. `v06b.mjs` re-does each of these correctly and passes **26/26** (round 1: 22/26).
  - Every scenario passes again: shell, create project, personal and in-project adds, filters, Projects counts, pin (including across sign-out/in), someone else's stars, priority cycle and stand-out, done look, actions menu, move by menu/drag/several, calm row, delete, rename paths.
  - S28 placement: sidebar 0,0,256×900; header x256; account 32×32 round; tabs → title → filters → add → list.
  - S29: light by default, instant dark, 365-day cookie, no flash on three pages.
  - D69: reduced motion cuts every transition to 1e-05 s.
- `v06c.mjs` + `v06d.mjs`: axe as above.
  - Phone 390 (touch) in light and dark: no overflow; tabs, "Open menu" and the account menu on screen; add, badge, Move selected and Unstar all work by touch.
  - 390 without touch hides Select; 320 and 720@2x have no overflow.
  - The 2 "failures" in v06c are my hover-then-click race on the selection state; v06d re-runs that state and axe reports 0.
- `reg.mjs` (01–05 through the new layout): **11/11**. Covers wrong password, keyboard add, priority before add, "Last changed by", Done under Open, competing edits with Save mine anyway, the 201-character refusal, Escape cancel, refusing to delete a busy project, empty project, and lost rename then a new title.
- #17 is unchanged: the sidebar shows 0 and the filters show no numbers while loading or after a failure (observation).

## 3. Break-the-behaviour (the new fixes; restored and rebuilt after each, each build checked)

| # | Sabotage | New test(s) | Result |
|---|---|---|---|
| 1 | redirects push again (the `replaceState` branch never taken), `route.ts` | "Back after deleting a project goes back past it", "A link to a missing project doesn't trap Back" | **caught** (2 failed) |
| 2 | no focus move when closing a tab, `Workspace.tsx` | "Closing starred tabs by keyboard…", "Closing the last tab on the Projects page…" | **caught** (2) |
| 3 | the correcting PATCH never sent | "A lost add, then changing the title / the priority…: one todo, as corrected" | **caught** (2) |
| 4 | no focus after a failed move | "A failed Move to keeps focus…", "A failed Move selected to keeps focus…" | **caught** (2) |

## 4. Traceability (this round)

- The new tests cover every round-1 FAIL path, each named after the behaviour: tab-close focus ×2, failed moves ×2, sign-in onto Projects, Back ×2, the subtitle, and the lost-add correction for title and priority. The Back tests sit under "Views in the address (built beyond the spec)".
- **Not tested:** the correction failing (F4) and the refused-title correction; reduced motion; the account menu on a phone; touch select boxes (unchanged from round 1).
- design.md, 04's design.md and the gap log (`docs/spec-changes-for-upstream.md`) record the correction and the Back behaviour.

## 5. UX points (owner's call)

1. **The My tasks subtitle** now reads "Tasks in no project, from everyone who shares this list" (the source and the builder's test agree). This settles round 1's gap-21 wording point. The view is still named "My tasks".
2. **A lost add is corrected by the next add, whatever it is.** After a lost "Buy milk", typing a *different* todo ("Call mom") and pressing Enter turns the saved "Buy milk" into "Call mom", so there is one todo. The user was told "Buy milk" wasn't saved, so the end state matches what they were shown. But someone who meant two todos must add "Buy milk" again (doing so makes the second one correctly).
3. Unchanged from round 1: select boxes always visible on touch (gap 25), the "Account" name (gap 23), Tab skipping Select (Shift+Tab reaches it), and the layout against the prototype (centred column, blank status line, two-line rows).

## 6. Real databases (read only)

`todo_encore`: migration 5, not dirty; 4 todos (ids 1, 2, 3, 5); 0 projects; 1 user; 1 session; 0 stars. Row checksums are identical before and after this run, and identical to the end of round 1. `todo_encore_dev` has no tables. Neither was written.

## 7. Timeline (+0530)

| Event | Time |
|---|---|
| Round 1 recorded (b7d421b), NOT YET logged (6189a08) | 20:57:24 / 20:57:55 |
| **ab77e5d** fixes | 21:05:41 (+8 m 17 s) |
| **f3b29a4** progress | 21:07:36 (+10 m 12 s) |
| This re-check | about 21:08–21:22 |

## 8. Cleanup

- Stopped my `encore run` (57889 free) and Vite (49914 free). No process from the clone is left.
- `encore namespace delete e2e` for app `4m5qe`. Removed containers `sqldb-4m5qe-{default,test-default}-…` (the e2e one went with the namespace), their named volumes, and the anonymous volumes I had recorded as mounted by those containers before removing them.
- `docker ps -a`, the volume list and the network list are **identical** to this round's before-snapshot.
- Host databases are only `todo_encore` and `todo_encore_dev`; no `todo_encore_t_*` is left.
- Port-list changes belong to other sessions (Elysia `bun src/server/index.ts`, Adonis `bin/server.ts`), not to me.
- The clone was removed. Screenshots from the re-run are in `scratchpad/screens-encore-06b/`.
