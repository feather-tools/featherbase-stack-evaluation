# Adonis change 06 (App layout and look): verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/adonis`, branch `claude/adonis-layout`, HEAD **f3b75b2** ("Progress: change 06 app layout, checklist and real database"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-adonis-06` (did not exist before). Nothing was built beforehand, and the clone was removed afterwards.
- Environment: Node 24.12.0, npm 11.6.2, Homebrew PostgreSQL on :5432. The verifier's only database was `todo_adonis_t_v06a` (README `.env` and the browser pass), dropped at the end. The test suite created and dropped its own `todo_adonis_t_<time>_<random>`. `todo_adonis` and `todo_adonis_dev` were only read, inside `begin read only` transactions.
- Ports: dev server on OS-picked 58637 (HMR 58643). `lsof` confirmed both were the verifier's, and both were free at the end. A `node` listener on 24678 belonged to someone else and was left alone.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Controls were found by role and exact accessible name. axe-core 4.13 came from the repo's `@axe-core/playwright`, with tags wcag2a/aa, 21a/aa and 22aa (the same set as the Elysia rounds). Scripts: `v06.mjs` (97 checks), `v06b.mjs` (keyboard focus, no-flash), `axecmp.mjs`, `probe.mjs`.
- Specs: the branch's `openspec/changes/` (without design.md and tasks.md) and `ENGINEERING.md` are **identical** to the canonical ones (`diff -r` is empty). That includes S28, S29 and D69.

## Verdict: **NOT YET**, two small FAILs

Every change-06 scenario passes in a real browser with two users, and so does every S28/S29 point: placement by bounding boxes, the calm row, the account menu, light by default, remembered, no flash, and reduced motion. Focus never lands on BODY, and the contrast issues found for Elysia are absent here. Two FAILs remain.

### F1: every tab's close button fails WCAG 2.2 target size (axe `target-size`, 2.5.8)

The "Unstar <project>" ✕ in "Starred projects" (`starred_tabs.tsx`, `p-1` + `size-3.5` icon) is **22×22 px** and touches its own tab link (link 289–363.25, button 363.25–385.25). The spacing exception can't apply. With the WCAG 2.2 AA tags, axe reports it on every page that shows tabs, in light and dark, at 1440 and at 390:
- desktop All tasks, Home, Projects and "with a selection": 1 violation each (2 nodes, one per tab);
- phone 390 All tasks: 2 nodes (light) and 3 nodes (dark).

With **one** tab it is still 1 node. The builder's axe test (`usability.spec.ts`) runs axe with default options, and axe 4.13 leaves `target-size` off by default. That is why the README can say "no violations… the tabs". It matters most on a phone, where these are touch targets. Fix: make the button at least 24×24 (for example `p-1.5` or `size-6`).

No spec names a WCAG level, so this rests on the tag set the evaluation has used for every stack. The owner may rule it an observation instead.

### F2: moving with a bad id in `ids` answers 500 (checklist #7)

`POST /api/todos/move` with `{"ids":[1.5]}`, `{"ids":["x"]}` or `{"ids":[2147483648]}` (and `projectId: null`) → **500** `{"errors":[{"message":"Internal server error"}]}`. No internals leak. The server log shows why: `status 422, "Error response breaks the API contract"`. The VineJS element errors for `ids.*` produce a 422 body, but that body fails the outgoing check against `validationErrorSchema`, so `handler.ts` replaces it with a 500. The messages already exist in `validators/todo.ts` (`'ids.*.number'` etc.). The builder's test *Moving with bad input is refused (422)* covers `[]`, a missing projectId, an unknown project and a repeated id, but not a bad element. Change 01 had the same class of failure (500 on bad ids).

Every other probe was a sensible 4xx: star on 999999 → 404; `abc`, `1.5` → 404 route not found; 2^63 → 404; star/unstar twice → 204/204; `ids []` → 422; 10 000 ids → 422 "Move at most 100 todos at once"; `projectId 2.6`, 2^63 or missing → 422; unknown project → 422; repeated id → 422; one id that isn't a todo → 404 with nothing moved; malformed JSON → 400; no session → 401.

## 1. README from a fresh clone (checklist #1–3, #8)

| Step | Exit | Time | Notes |
|---|---|---|---|
| `npm ci` | 0 | 3 s | 0 vulnerabilities |
| `npx playwright install chromium` | 0 | 1 s | already present |
| `cp .env.example .env` + `node ace generate:key` | 0 | <1 s | |
| set `DATABASE_URL` (the verifier's `todo_adonis_t_v06a`), `createdb` | — | — | |
| `npm run migrate` | 0 | 1 s | 6 migrations, including `create_project_stars_table`, and the schema classes were regenerated |
| `npm run check` | 0 | 9 s | tsc ×2, eslint, openspec: 8 passed |
| `npm test` | 0 | 94 s | **200 passed (200)**, functional + browser, 01–06 |
| `npm run dev` (`PORT`/`HOST` in the shell) | running | ~5 s | `/health/ready` 200, `{"ready":true}`. The Tuyau registry was regenerated with no diff |

- `git status --porcelain` was empty after the README steps, after the dev runs and after the sabotage runs. The suite left no `todo_adonis_t_*` database behind.
- **Dev UI (#2):** used for the whole browser pass below. There were no console errors.
- **Stop and restart (#8), dev only:** SIGTERM to the app process (the `ace serve` child) exited in **0.12 s** and freed the port. After a restart on the same port, all data was still there (33 todos, 3 projects, 4 stars, 7 users). *Observation:* SIGTERM to `npm run dev` or to the `node ace serve` watcher did nothing for 15 s. SIGINT (Ctrl+C) stopped both at once. While the old watcher still held 58637, a second `npm run dev` with `PORT=58637` silently took **63927** instead of failing. This is dev tooling only, since production hardening is deferred (D64).

## 2. Change-06 scenarios in the browser (two users, 1440×900)

| Requirement / scenario | Result | Evidence |
|---|---|---|
| *See the shell* | PASS | Sidebar links in order My tasks `/`, All tasks `/all`, Projects `/projects`, Errands, Garden, Home. Open counts are the link's description ("2 open", "6 open", Errands "2 open", Garden "0 open", Home "2 open"). After sign-up the first view is `/` = My tasks |
| **Projects entry count (builder's gap #26)** | reported | The Projects entry has **no count and no description**; each project shows its open count. The prototype shows the project count there, and the Rules say "Sidebar counts are open tasks". The builder raised this in `docs/spec-changes-for-upstream.md` #26. Elysia shows "3 projects", so the two stacks now differ. The owner should decide |
| *Add a personal task* | PASS | "Book dentist" in My tasks → `projectId null`, listed there. All tasks labels it "My tasks" |
| Adding in All tasks | PASS | → `projectId null` |
| *Add inside a project* | PASS | "Buy milk" in Errands → Errands' id |
| *Create a project* | PASS | Projects → New project (dialog) → "New project title" → Create project, three times. Garden appears in the "Projects" list and the sidebar. Focus returns to New project |
| Projects page counts | PASS | "Errands 0 open · 0 done", "Garden 1 open · 0 done", "Home 1 open · 1 done" (at that point) |
| *Filter a project* | PASS | Home + Open → only the 2 open tasks. "All 3 / Open 2 / Done 1", Open current |
| Filters above every list | PASS | My tasks (All 2/Open 2/Done 0), All tasks (7/6/1), each project. Filters y169 < add box y211 < list y279 |
| *Pin a project* | PASS | Home (sidebar ☆), then Errands (Projects page), then Garden (project header) → tabs "Home, Errands, Garden" in star order. A tab opens its project. Sign out (account menu) → sign in → same tabs |
| *Someone else's stars* | PASS | Sam's first sign-in: no tabs. Sam stars Errands → Sam sees "Errands", and Ann's tabs are unchanged ("Home" only at that point). `GET /api/stars` for Sam → Errands only |
| Closing a tab | PASS | "Unstar Errands" → tabs "Home, Garden". The project still exists. Star buttons expose `aria-pressed` |
| *Change priority in one click* | PASS | "Priority: Normal" → "Priority: High". Saved `high` and still High after reload. The row gets an inset red bar (`inset 3px` red-600) and a light red background (`data-stands-out`) |
| Badge cycles | PASS | High → Low (`lucide-arrow-down`) → Normal (`lucide-minus`) → High (`lucide-flag`), word + icon. Focus stays on the badge |
| Done looks done | PASS | Title `line-through`, muted colour. A done High row has no bar (shadow none). The badge is not faded |
| Actions menu contents | PASS | menuitem Rename · label Priority with menuitemradio Low/Normal/High · label Move to with menuitems for My tasks and each project except the current one · menuitem Delete |
| Move via the actions menu | PASS | Renew passport → Garden. Status "Moved "Renew passport" to Garden" |
| *Move by dragging* | PASS | A done High "Buy milk" dragged onto sidebar Home → Home's id. Priority `high` and done `true` unchanged |
| Drag onto My tasks / onto All tasks | PASS | My tasks → `projectId null`. All tasks is not a drop target (nothing changes) |
| *Move several* | PASS | Two selected → "2 selected" → Move selected to → My tasks: both null |
| Rename, Priority, Delete from the menu, and double-click rename | PASS | The editor is focused and saves. Priority ▸ Low saved. Double-click saves. Delete removes the task |
| *Use the actions menu* (Delete) | PASS | Gone from the API. Focus → the next row's Task actions |
| Console | PASS | No errors in the whole run |

## 3. S28: shell placement and a calm task row (bounding boxes, 1440×900)

| Point | Result | Measured |
|---|---|---|
| Sidebar full height from y=0 | PASS | `aside` x0 y0 w256 h900 |
| App name at the top of the sidebar | PASS | "Todos" link inside the aside, y0–56 |
| Top bar beside the sidebar, over the body only | PASS | `banner` x256 (the sidebar's right edge) y0, right edge 1440 |
| Account button in the top bar | PASS | x1372 y9.5, 36×36, radius full, "AL" for `ann.lee-…` |
| Tabs inside the body, above the title | PASS | Tabs `nav` inside `main`, y76–113. h1 y133 |
| Title → filters → add box → list | PASS | y133 → 169 → 211 → 279 |
| Sidebar still full height after scrolling | PASS | scrollY 725: aside top 0, bottom 900 (sticky) |
| **One visible check per row** when nothing is selected | PASS | 3 rows each show only `Done` (Select hidden: `checkVisibility({opacityProperty})`) |
| The done check is round | PASS | radius full, 20 px |
| Select shows on hover, on that row only | PASS | Hovered row: Select+Done. Others: Done |
| **Select reachable by keyboard** | PASS | Tab from "New todo title" → "New todo priority" → `Select` on the first row, opacity 1. Space selects |
| While selecting, every row shows Select | PASS | Keyboard route and mouse route (hover + tick) |
| After Clear | PASS | Rows show Done only. Focus goes to "New todo title" |

## 4. S29: account menu and theme

| Point | Result | Evidence |
|---|---|---|
| Light by default | PASS | Server HTML without the cookie: `<html lang="en" data-theme="light">`. Body `oklch(1 0 0)` |
| Menu: email, light/dark switch, Sign out | PASS | Label "Signed in as <email>". menuitems "Switch to dark theme" and "Sign out". In dark the item reads "Switch to light theme" |
| *Switch to dark*: instant | PASS | `data-theme="dark"`, `color-scheme: dark`, body `oklch(0.145 0 0)` immediately. Works by keyboard too, and focus returns to "Account menu" |
| Remembered on this browser | PASS | Cookie `app_theme=dark`, Path=/, SameSite=Lax, 365 days. Reload → dark. New tab (`/projects`) → dark |
| **No flash** (server-rendered) | PASS | The Edge layout writes the cookie into `<html data-theme>`: the served HTML is `<html lang="en" data-theme="dark">`. An init script saw `data-theme="dark"` when `<body>` was inserted. A hostile cookie value is HTML-escaped |
| Per browser | PASS | Sam's context stays light |
| Reduced motion | PASS | Normal: row `animation 0.16s`, `transition 0.15s`, Select transition 0.15s. With `reducedMotion: 'reduce'`: all 1e-05 s |
| Phone: account menu | PASS | Menu at x150–374 of 390. Sign out at x154–370 |

## 5. Focus after the actions that failed for Elysia (keyboard only, 1.2–1.5 s settle)

| Action | Focus lands on |
|---|---|
| Task actions → Move to ▸ Garden from My tasks (row leaves the view) | the next row's `Task actions` |
| Same, by mouse | the next row's `Task actions` |
| Select (Space) → Move selected to ▸ Garden (rows leave) | `New todo title` |
| Closing a tab ("Unstar Errands") | the next tab's close button ("Unstar Garden") |
| Closing the last tab | the view's `h1` (`tabIndex -1`) |
| Delete from the menu | the next row's `Task actions` |
| Priority ▸ High from the menu | that row's badge |

Never BODY.

## 6. Phone 390 (mobile + touch) and narrow widths

| Check | Light | Dark |
|---|---|---|
| "Open menu" x16, avatar x338–374, no sidebar, tabs on screen, overflow 0, no control off screen | PASS | PASS |
| Sheet lists every view with counts, and choosing a view closes it | PASS | PASS |
| axe with the sheet open | 0 | 0 |
| axe All tasks | **F1** only | **F1** only |
| Star from the sheet, badge, Move to, Select by tap (14×14 box at x29) + Move selected to → Errands, New project, account menu | PASS | — |
| 320×700 and 720×450@2x: overflow 0, nothing off screen | PASS | — |

## 7. axe summary (done rows of every priority, open High and Low rows, All tasks count **19**, My tasks **17**)

| Page | Light | Dark |
|---|---|---|
| Desktop All tasks | **F1** (2 nodes) | **F1** (2) |
| Desktop Home | **F1** | **F1** |
| Desktop Projects | **F1** | **F1** |
| Desktop, with a selection | **F1** | — |
| Actions menu open | `aria-hidden-focus` | `aria-hidden-focus` |
| Account menu open | `aria-hidden-focus` | `aria-hidden-focus` |
| Phone All tasks / sheet open | F1 / 0 | F1 / 0 |

There is **no** `color-contrast` violation anywhere. The count pills are `oklch(0.46)` on `oklch(0.94)` at 12 px, which passes with two digits (the Elysia F3 failed here). Done titles and badges pass too. `aria-hidden-focus` on `#app` while a Radix menu is open is the same *observation* as for Elysia. The builder's test deliberately scans only `[role=menu]` in that state.

## 8. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Tests run | Result |
|---|---|---|---|
| 1 | Stars not scoped to the person (removed `.where('project_stars.user_id', userId)`, `models/project.ts`) | group *Star projects as tabs* (API + browser) | **caught**: 2 failed, "expected ['Errands'] to deeply equal []" |
| 2 | Select box not shown on focus (removed `group-focus-within/row:opacity-100` and `focus-visible:opacity-100`, `todo_item.tsx`) | group *A calm task row* | **caught**: 1 failed (the keyboard-focus test times out waiting for opacity 1). The hover scenario still passes, correctly |
| 3 | Server ignores the theme cookie (layout always writes `light`, `inertia_layout.edge`) | group *Account menu and theme* | **caught**: "expected '<html lang="en" data…' to match /data-theme="dark"/" |

## 9. Two-way traceability (change 06)

**Scenarios → tests:** all 14 are covered, with exact values: *See the shell* (link order, counts, and bounding boxes for the aside, app name, top bar, tabs → title → filters → add box → list), *Switch to dark* (initials, email, instant, served HTML, new page, back to light), *Add a personal task*, *Add inside a project*, *Create a project*, *Pin a project* (incl. sign-out/in), *Someone else's stars* (API + browser), *Filter a project*, *Change priority in one click*, *Move by dragging* (title/priority/done unchanged), *Move several* (API + browser), *Select several*, *Use the actions menu*, *Phone width*, and projects' *One project's open work*.

**MUSTs and rules with no test:**
- Reduced motion (D69): no test mentions it. It works (§4).
- Account menu on a phone: *Phone width* doesn't open it. It works (§6).
- Target size (F1): the axe test runs without the WCAG 2.2 rules.
- Bad ids in a move (F2).
- "Remembered … later": the cookie's lifetime isn't asserted (a new page in the same context is).

**Tests → spec:** every change-06 test is named after a scenario or quotes requirement text: tab order and closing, cycle and icons, done look, keyboard route, keyboard-focused select box, menu rename/priority/double-click, theme starts light, projects' open/done counts, deleting a project removes stars, 404/401/422 for stars and moves.

**design.md "Built beyond the spec":** present, with 7 entries (view URLs, stars/move API, project counts in JSON, move status, drop highlight, star on header and Projects page, motion). Not listed: the **100-id cap** on a bulk move, and the "Project actions" menu (it is in the gap log, #31). tasks.md: 5/5 ticked.

**Raised by the builder for the owner** (`docs/spec-changes-for-upstream.md` #26–33): the Projects count (above), view addresses, the "Account menu" name and initials rule, focus targets, keyboard select box, Project actions, signed-out pages following the theme, and #33: a move bumps `version` and "last changed by". #33 is the owner's call, and it is not counted as a FAIL.

## 10. Other observations (not FAILs)

1. **README's "Product evolution" table is stale:** row 6 is still "Declarative application and Milestones", linking to `openspec/changes/06-declarative-project-framework/proposal.md`, which doesn't exist on the branch. Rows 7 and 8 are missing. The canonical `spec/README.md` has "6. App layout and look" and "7. Tables…". The "The application" section below it is current.
2. The browser tab title is "My tasks - AdonisJS" (the kit's app name), while the app calls itself "Todos".
3. Rows carry "Added by … · Last changed by …" on one truncated line, so rows are two lines tall at 1440. The prototype's rows are one line.
4. Dev watcher and SIGTERM, and the silent port fallback (§1).
5. Checklist #17 (counts while loading or failed) was not re-checked this round.

## 11. Real databases, read only

- `todo_adonis`: 6 migrations (latest `create_project_stars_table`), 9 todos (ids 1–4, 6–10), 2 projects, 0 stars, 2 users.
- `todo_adonis_dev`: 6 migrations, 16 todos, 8 projects, 2 stars, 9 users.

Neither was written.

## 12. Timeline (commit times, +0530; the builder was a sub-agent)

| Event | Time | From the first commit after impl/adonis |
|---|---|---|
| Branch created from impl/adonis c399853 | 17:04:20 | −5 m 03 s |
| **6e44703** first commit ("Re-check notes", not 06 code) | 17:09:23 | 0 |
| Canonical S28 / D69 land on impl/adonis | 17:24:03 / 17:24:17 | +14 m 40 s |
| 637ad1f WIP server side (stars, move, pages, Tailwind), and merge of S28 | 17:24:38 | +15 m 15 s |
| Canonical S29 (81c6314), merged 9d1476b | 17:27:19 / 17:29:21 | +20 m 00 s |
| **39faa21** change 06 UI (shadcn/ui + Tailwind, account menu…) | 18:12:11 | **+62 m 48 s** |
| 5b02e7d records (design, README, FRAMEWORK-USAGE, gaps, screenshots) | 18:17:48 | +68 m 25 s |
| **f3b75b2** progress | 18:26:06 | **+76 m 43 s** |

Measured from the first change-06 commit (637ad1f), the build took 61 m 28 s. Unlike Elysia's first round, this builder had S28, S29 and D69 before writing the UI, so there was no spec drift. Output tokens and tool time: not available (no transcript).

## 13. Cleanup (#15)

- The verifier's dev server (npm → `ace serve` → app) was stopped, and 58637/58643 were checked free. So was the accidental second instance on 63927.
- `todo_adonis_t_v06a` was dropped. Only `todo_adonis` and `todo_adonis_dev` remain, the same as before. The clone was removed.
- Screenshots (scratchpad `screens-adonis-06/`): `desktop-1440-home-light.png`, `desktop-1440-home-dark.png`, `desktop-1440-all-light.png`, `desktop-1440-all-dark.png` (full page), `desktop-account-menu-light.png`, `desktop-account-menu-dark.png`, `desktop-actions-menu-light.png`, `phone-390-light.png`, `phone-390-dark.png`, `phone-390-menu-light.png`, `phone-390-menu-dark.png`, `phone-390-account-menu.png`.
- *Note:* the scratchpad is shared with the earlier verifiers. This run's `v06b.mjs`/`v06b.json` overwrote the files of the same name that the Elysia VERIFY-2 cites. The results above are the record.
