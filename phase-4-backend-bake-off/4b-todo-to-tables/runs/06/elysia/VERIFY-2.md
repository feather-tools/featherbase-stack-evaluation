# Elysia change 06 (App layout and look): re-verification after the feedback round

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-layout`, HEAD **71ea239** ("Progress and spec gaps: change 06 feedback round"). Confirmed on the branch ref and in the clone.
- Previous round: [VERIFY.md](VERIFY.md) (HEAD 242f718, NOT YET: F1 focus to BODY, F2 done-badge contrast, S28/S29/D69 not built).
- Fresh clone: `scratchpad/verify-elysia-06b` (did not exist before). Removed afterwards.
- Environment: Bun 1.3.9, Homebrew PostgreSQL on :5432. The verifier's own throwaway database was `todo_elysia_t_v06b` (dropped at the end). `todo_elysia` and `todo_elysia_dev` were not touched.
- Ports: all OS-picked. They were 62875 (production start), plus 64045/64046 (dev API and Vite). `lsof` confirmed each was the verifier's own and free at the end. A `bun` listener on 56784 that belonged to someone else was left alone.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Controls were found by role and exact name. axe came from the repo's `@axe-core/playwright` (wcag2a/aa, 21a/aa, 22aa). The script is in the scratchpad (`v06b.mjs`), and `v06b.json` holds its results: 59 of 65 checks pass, and all 6 failures are covered below.
- Specs: the branch's `openspec/changes/06-app-layout/` (without design.md and tasks.md) and `ENGINEERING.md` are **identical** to the canonical ones (`diff -r` is empty). That includes S28, S29 and D69.

## Verdict: **NOT YET**, one small FAIL left

Both earlier FAILs are fixed, and every S28/S29 point passes in a real browser. What still blocks acceptance is one colour-contrast failure. It was already in the first build, but the first round missed it (F3 below).

### F3: the sidebar's count pills fail contrast in light mode (WCAG 1.4.3)

The open-count pills (`rounded-full bg-muted text-xs text-muted-foreground`, in `Shell.tsx`) use `#737373` on `#f5f5f5`, which is **4.34:1** for 12 px text. That's below 4.5:1. axe reports it as a `color-contrast` violation as soon as a count has two digits (`#…-count-all`, "11"). For one-digit counts it reports the check only as *incomplete* ("content too short"), but those pills have the same colours and fail the same way (computed as 4.35). Desktop All tasks, Home and the open account menu each had 1 violation in light mode. Dark mode is fine (5.86:1). The same classes were in 242f718. The first round missed this because every count there had one digit. The builder's axe test also seeds fewer than 10 open tasks, so it can't catch this either. The fix is a darker foreground on the pill (`text-foreground/70` or similar).

### Previous FAILs

| # | Then | Now | Evidence (checked after a 1.5 s settle) |
|---|---|---|---|
| F1 | focus → BODY after Move to (task leaves the view) | **fixed** | My tasks, "K2", Move to ▸ Garden by keyboard: moved, and focus lands on the next row's `Done` |
| F1 | … after Move selected to | **fixed** | "K1" selected with Space, Move selected to ▸ Garden: moved, and focus lands on the first row's `Done` |
| F1 | (new check) moving the last task out empties the list | PASS | focus → the add box (the builder's test also covers this) |
| F1 | … after closing a tab by keyboard | **fixed** | "Unstar Errands" → focus moves to the `Home` tab link. Closing the last tab → focus moves to `New todo title`. Both projects still exist, unstarred |
| F2 | done badges fail axe (opacity-60) | **fixed** | the opacity is gone (computed opacity 1). Worst computed ratios, light: open High 7.64, done badges 7.49, done title 4.74. Dark: open High 11.12, done badges 6.94. axe with done High/Normal/Low rows: dark 0 violations on Home and All tasks. Light: the badges pass, and the only violation is F3 |

## 1. README from a fresh clone

| Step | Exit | Time |
|---|---|---|
| `bun install --frozen-lockfile` | 0 | 2 s |
| `bunx playwright install chromium` | 0 | <1 s |
| `bun run db:migrate` | 0 | <1 s ("Migrations applied") |
| `bun run build` | 0 | 2 s |
| `bun run check` | 0 | 3 s (tsc + openspec: 8 passed) |
| `bun run test` | 0 | 64 s: **API 59 pass / 0 fail; browser 91 passed** (86 → 91) |
| `bun run start` (OS-picked `PORT`) | running | `{"ready":true}` |

- `git status --porcelain` was empty after the README steps, the dev run and the sabotage runs. The suite left no `todo_elysia_t_*` databases behind.
- **Dev commands:** `dev:server` (with `PORT`) plus Vite using a copy of the config in `node_modules/`, because `vite.config.ts` still hard-codes 5203/8103 (an observation, the same as last round). `/api/todos` is proxied and returns 401 JSON, and `/projects/1` returns 200. In the dev UI: sign up → My tasks → add a task → Dark → reload. The page stays on `/my-tasks` and is dark before first paint (html class `dark` when `<body>` was inserted; this comes from the inline script in `index.html`). There were no console errors apart from the expected 401s.

## 2. S28: shell placement and a calm task row (1440×900, bounding boxes)

| Point | Result | Measured |
|---|---|---|
| Sidebar runs the full height from y=0 | PASS | `aside` x0 y0 w240 h900 (the viewport is 900) |
| App name at the top of the sidebar | PASS | h1 "Todos" inside the aside, y0–48 |
| Top bar beside the sidebar, over the body only | PASS | `header` x240 (= the sidebar's right edge) y0, right edge 1440. It is not inside the aside |
| Account button in the top bar | PASS | x1384 y8, 32×32 |
| Tabs inside the body, above the title and filters | PASS | tabs nav is inside `main`, y60–98. Title y110, filters y110 (on the title's row, right-aligned) |
| Sidebar still full height after scrolling a long list | PASS | 25 extra tasks, scrollY 1619: the sidebar's inner panel stays sticky at top 0 and reaches the bottom (900) |
| Sidebar order and counts | PASS | My tasks 2 open · All tasks 7 open · Projects 3 projects · Errands · Garden · Home |
| **One visible check per row** when nothing is selected | PASS | every row shows only `Done` (Select is at opacity 0, checked with `checkVisibility({opacityProperty})`) |
| The done check is round | PASS | radius 9999px, 18 px wide |
| Select box shows on hover, on that row only | PASS | the hovered row shows Select+Done, other rows Done only. It hides again when the pointer leaves |
| **Select box reachable by keyboard** | PASS | Tab from the add box: `New todo priority` → `Select@<first row>`. Opacity 1 on focus, and Space selects |
| *Select several*: boxes on every row while selecting, gone after Clear | PASS | during the selection every row shows Select+Done ("1 selected"). After Clear, rows show Done only, except the row that now has focus (Clear moves focus to the first row's Done, so that row keeps its box by the focus rule) |
| Mouse route: hover, tick Select, move away | PASS | the other rows show Select+Done |

## 3. S29: account menu and theme

| Point | Result | Evidence |
|---|---|---|
| Light by default | PASS | server HTML is `<html lang="en">` with no class. body background `oklch(1 0 0)` |
| Round avatar with initials | PASS | `ann.lee-…@example.com` → "AL". Radius 9999px, inside `header`, accessible name "Account" |
| Menu: email, light/dark switch, Sign out | PASS | the menu shows the email. menuitemradio Light (checked) / Dark. Sign out is a menuitem |
| *Switch to dark*: the change is instant | PASS | `html.dark`, `color-scheme: dark`, body `oklch(0.145 0 0)` immediately, with the menu still open |
| Remembered on this browser | PASS | cookie `theme=dark`, Path=/, SameSite=Lax, lasts 365 days. Reload → dark. A new tab in the same browser → dark |
| **No flash** | PASS | the server renders `<html lang="en" class="dark" style="color-scheme: dark">` when the cookie says dark (checked on `/` and `/projects/1`). An init script recorded the html class at insertion as `dark`, and the first animation frame as dark. In dev, the inline head script does the same |
| Per browser, not per account | PASS | Sam in another browser context stays light. Switching Ann back to Light → reload stays light |
| Reduced motion honoured | PASS | with motion allowed: row `transition 0.15s`, `animation enter 0.15s`. With `reducedMotion: reduce`: row transition, row animation and the Select box's transition all 1e-05 s |
| Phone: account menu | PASS | on screen at x122–378 of 390. Dark and Sign out reachable. After switching to dark and reloading, the phone page is dark |

## 4. Change-06 scenarios: quick regression

All PASS: *Create a project* (Garden on the page and in the sidebar), *Add a personal task* (no project; All tasks labels it "My tasks"), *Add inside a project*, *Pin a project* (Errands, Home kept after signing out and back in through the account menu), *Someone else's stars* (Sam's Garden star doesn't appear for Ann), *Filter a project* (Home: All 5 / Open 4 / Done 1, done hidden under Open), *Change priority in one click* (Normal → High, stands out, saved), *Move by dragging* (a done High task dragged onto Home: title, priority and done unchanged; dragging onto My tasks gives no project), *Move several* (both no project), *Use the actions menu* (Rename, Priority, Move to, Delete → deleted), double-click rename saved. Console: no errors apart from the one expected 401.

## 5. Phone 390 (mobile + touch) and narrow widths

| Check | Light | Dark |
|---|---|---|
| Layout: "Open menu" at x12, avatar at x346–378, tabs x16–374, sidebar hidden, overflow 0 | PASS | PASS |
| Menu lists every view with counts. Choosing Home closes the sheet | PASS | PASS |
| axe: All tasks 0 violations, menu open 0 | PASS | PASS |
| Account menu on screen, with theme and Sign out | PASS | (dark set from it) |
| Select box reachable by touch (x29–45), and Move selected to → Errands works. While selecting, the other rows show their box | PASS | — |
| 320×700 and 720×450@2x: overflow 0, no control off screen | PASS | — |

## 6. axe summary (this round)

| Page | Light | Dark |
|---|---|---|
| Desktop Home with done rows | 1: **F3** count pill | 0 |
| Desktop All tasks with done rows | 1: **F3** | 0 |
| Desktop account menu open | F3 + `aria-hidden-focus` | — |
| Desktop actions menu open | — | `aria-hidden-focus` |
| Phone All tasks / menu open | 0 / 0 | 0 / 0 |
| Phone account menu open | `aria-hidden-focus` | — |

`aria-hidden-focus` on `#root` while a Radix menu is open is the same *observation* as last round: Radix hides the rest of the page but leaves it focusable, and the menu traps focus.

## 7. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | the server ignores the theme cookie (`renderPage` never adds `dark`), `server.ts` | *Scenario: Switch to dark* | **caught**: the served HTML doesn't contain `class="dark"` |
| 2 | Select box no longer shown on focus (removed `group-focus-within`/`focus-visible` opacity), `TaskRow.tsx` | *A calm task row — the selection box shows when a keyboard reaches it* | **caught**: opacity "0" ≠ "1" (the scenario test still passes, correctly) |
| 3 | no fallback to the add box after Move selected empties the list, `TaskView.tsx` | *Move tasks easily — focus stays useful when moved tasks leave the view* | **caught**: `New todo title` not focused |

## 8. Traceability (S28 / S29)

**Scenarios → tests:** *See the shell* now asserts the placement with bounding boxes: the aside at y0 with full height, the app name above the entries, the account button and tabs right of the sidebar, tabs above the title, and filters on the title's row before the add box. *Select several* (opacity 0 → hover 1 → every row 1 while selecting → 0 after Clear, plus the round check). *Switch to dark* (instant, with the menu open, and the server-rendered dark HTML checked, then reload and another page stay dark, and another browser is light). There are also requirement tests for keyboard-reached Select, initials, and focus after moves and after closing tabs (both check that focus stays settled). The axe test now seeds done tasks of every priority.

**MUSTs with no test:**
- Reduced motion (D69): nothing tests it. It works (§3).
- The account menu on a phone: *Phone width* doesn't open it. It works (§5).
- "Remembered … when I come back later": the tests use reload and navigation in the same context. The cookie's 365-day lifetime isn't asserted.
- F3: the axe test has fewer than 10 open tasks, so it can't see the count-pill contrast.

**Tests → spec:** all the new tests are named after S28/S29 scenarios or requirement text.

**Raised by the builder for the owner** (`docs/spec-changes-for-upstream.md` #10–14): the name "Account", Light/Dark as two radio items, the initials rule, where focus goes after a control removes itself, and **#13: "Created by / Last changed by" hidden below 640 px**. #13 makes change 02's *Show who did what* desktop-only. That is a behaviour change, and it has been raised rather than silently kept, so it is the owner's call. It isn't counted as a FAIL here.

## 9. Screenshots (scratchpad `screens-elysia-06b/`)

`desktop-1440-light.png`, `desktop-1440-dark.png`, `desktop-1440-all-light.png` (full page), `desktop-account-menu-light.png`, `desktop-account-menu-dark.png`, `phone-390-light.png`, `phone-390-dark.png`, `phone-390-menu-light.png`, `phone-390-menu-dark.png`, `phone-390-account-menu.png`.

## 10. Timeline (commit times, +0530)

| Event | Time |
|---|---|
| Canonical S28 / D69 / S29 | 17:24:04 / 17:24:17 / 17:27:19 |
| 87b6344 S28 feedback (full-height sidebar, tabs in body, round check, motion) | 17:28:20 |
| First verification recorded (97a06cd) | 17:37:26 |
| 22321ee round 2 (account menu + theme, focus, badges, placement) | 17:45:36 |
| **71ea239** progress and spec gaps | 17:48:32 |

So the feedback round took about 24 minutes of commit time, from the S28 spec commit (17:24) to the last commit.

## 11. Cleanup

The verifier's production server, dev API and Vite were stopped, and their ports were checked free. `todo_elysia_t_v06b` was dropped and the scratch clone was removed. The Vite config copy lived only inside the removed clone's `node_modules/`. `todo_elysia_t_31bdb4d33c86` was already there before the first round and is still not the verifier's, so it was left in place.
