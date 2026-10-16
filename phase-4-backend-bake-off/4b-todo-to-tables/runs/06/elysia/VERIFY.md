# Elysia change 06 (App layout and look): verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/elysia`, branch `claude/elysia-layout`, HEAD **242f718** ("Progress and spec gaps: change 06 app layout"). Confirmed on the branch ref and in the clone.
- Fresh clone: `scratchpad/verify-elysia-06`, nothing built beforehand. It was removed afterwards.
- Environment: Bun 1.3.9 and Homebrew PostgreSQL on :5432. The verifier used its own throwaway databases `todo_elysia_t_v06a` (README and tests) and `todo_elysia_t_v06b` (browser pass), and dropped both at the end. `todo_elysia` and `todo_elysia_dev` were only read, inside `begin read only` transactions.
- Ports: all OS-picked: 49330 (production start), plus a dev API and a dev Vite port. `lsof` showed each listener was the verifier's own, and each was stopped at the end.
- Browser: Playwright 1.63 + Chromium from `acceptance/node_modules`. Controls were found only by role and exact accessible name. axe-core came from the repo's own `@axe-core/playwright`, with tags wcag2a/aa, 21a/aa and 22aa. Scripts are in the scratchpad (`browse06.mjs`, `focus06.mjs`, `axe06.mjs`, `dev06.mjs`); `browse06.json` has 56 passing checks.
- Specs: canonical `spec/openspec/changes/06-app-layout/` and `spec/ENGINEERING.md`, compared with the branch's copies (§7).

## Verdict: **NOT YET**

Every scenario of change 06, as the branch's spec states it, passes in a real browser with two users, and the tests for 01–06 pass. The branch is held back by two accessibility FAILs, and by the canonical spec having moved on after the build (§7).

### FAILs

**F1: focus lands on nothing after three of the new keyboard actions** (change 05 *Everything by keyboard*: "focus MUST land on a sensible, enabled control, never on nothing"). This is a regression of 05 through 06's new actions. Driven by keyboard only, `document.activeElement` is `BODY` after each of these (checked with a 1.5 s wait):
- **Task actions → Move to ▸ a project, from My tasks.** The task leaves the view, so its row and its Task actions button disappear.
- **Select + Move selected to** (the selected rows leave the view).
- **Closing a tab by keyboard** ("Unstar <project>" in "Starred projects"). The tab and its button disappear.

In these cases focus does land correctly: Move to when the task stays in view (All tasks) → that row's Task actions; the priority badge → itself; Star → "Unstar <project>"; Delete from the menu → the next row's Done. The builder's keyboard test for Move to (`Move tasks easily — by keyboard`) checks the move but not where focus goes afterwards.

**F2: axe fails on colour contrast (done tasks' priority badges).** `PriorityBadge` adds `opacity-60` when a task is done, so the badge text falls below 4.5:1:

| Badge | Foreground | Background | Ratio |
|---|---|---|---|
| High | `#c56a71` | `#fff7f7` | 3.5:1 |
| Low | — | — | 2.89:1 |

The badge is an active button (it still cycles), so WCAG 1.4.3's exception for inactive components doesn't apply. axe: desktop All tasks 1 violation (2 nodes), a project with a done High task 1 (1 node), phone All tasks 1 (2), phone menu open 1 (2). The Projects page had 0. The builder's axe scan (sign-in, list, rename error) has no done rows, so it can't catch this, and the README claims "no violations".

### Spec moved after the build (not the builder's fault, but open)

The canonical change 06 was revised after 242f718 (17:11). The revisions: S28 *shell placement and calm task row* (17:24), D69 *tasteful UI polish* in ENGINEERING (17:24), and S29 *account menu and light/dark theme* (17:27), which also updated `prototype.html`. None of it is built:
- The sidebar is not full height with the app name at its top. The top bar spans the full width and holds the tabs, instead of sitting over the body with the tabs at the top of the body.
- There is no account button (round avatar with initials) and no account menu (email, light/dark switch, Sign out). There is no theme and no remembered theme.
- *A calm task row*: every row has two square checkboxes (Select and Done). The spec wants one round done check, with the select box shown only on hover, on focus, or while a selection is active.
- ENGINEERING's new motion polish, with reduced motion respected.

## 1. README from a fresh clone (checklist #1–3, #8)

| Step | Exit | Time | Notes |
|---|---|---|---|
| `bun install --frozen-lockfile` | 0 | 1 s | 516 packages |
| `bunx playwright install chromium` | 0 | 1 s | already present |
| `bun run db:migrate` | 0 | <1 s | "Migrations applied" (5, including 0004 `project_stars`) |
| `bun run build` | 0 | 2 s | |
| `bun run check` | 0 | 3 s | tsc + openspec validate: 7 passed |
| `bun run test` | 0 | 55 s | **API 59 pass / 0 fail; browser 86 passed** (01–06) |
| `bun run start` (`PORT` OS-picked) | running | ~1 s | readiness `{"ready":true}` |

- `git status --porcelain` was empty after the README steps, after the dev run and after the sabotage runs. The suite left no `todo_elysia_t_*` databases behind.
- **Dev commands (#2):** `bun run dev:server` (with `PORT`) and Vite both started. `/` → HTML, `/api.ts` → JS module, `/api/todos` → proxied 401 JSON, and `/projects/1` falls back to `index.html`. In the dev UI: sign up → My tasks → add "Dev mode task" → reload stays on `/my-tasks` with the task shown and Tailwind styles applied. The only console errors were the expected 401s before sign-up. *Observation (unchanged from 05):* `vite.config.ts` hard-codes port 5203 (strictPort) and proxy target 8103, so the verifier used a copy of the config with its own ports, placed in `node_modules/` so the checkout stayed clean.
- **Stop (#8):** SIGTERM exited in 0.04 s and freed the port. After a restart on the same port, the todos and stars were still there.

## 2. Change-06 scenarios in the browser (by role + name)

Two users, Ann and Sam, in separate browser contexts, at 1440×900 unless stated.

| Requirement / scenario | Result | Evidence |
|---|---|---|
| Shell: *See the shell* | PASS | h1 "Todos", "Signed in as …", "Sign out". Sidebar links in order My tasks (`/my-tasks`), All tasks (`/`), Projects (`/projects`), Errands, Garden, Home. Open counts are the accessible description: My tasks "2 open", All tasks "7 open", Errands "3 open", Garden "0 open", Home "2 open" |
| *Add a personal task* | PASS | "Book dentist" added in My tasks: `projectId null`, listed in My tasks. In All tasks it is labelled "My tasks" |
| Adding in All tasks | PASS | "Added in all" → `projectId null` |
| *Add inside a project* | PASS | "Buy milk" added in Errands → `projectId` = Errands. All tasks labels it "Errands" |
| *Create a project* | PASS | Projects → New project → "New project name" → Create project, three times. "Garden" appears in "Every project" and in the sidebar |
| Projects page counts, and choosing a project | PASS | "Errands 3 open · 0 done", "Garden 0 open · 0 done", "Home 2 open · 1 done". Choosing Home → heading Home, 3 rows |
| *Filter a project* (and projects' *One project's open work*) | PASS | Home + Open → only the 2 open tasks. Buttons "All 3", "Open 2", "Done 1"; Open is `aria-pressed=true` |
| Filters above every list | PASS | My tasks (All 2/Open 2/Done 0), All tasks (8/7/1) and Errands (3/3/0): the filter nav sits above the "Todos" list |
| *Pin a project* | PASS | Star Errands (sidebar), then Star Home (Projects page) → tabs "Errands, Home" in star order. Clicking a tab opens that project. Sign out → sign in → still "Errands, Home" |
| *Someone else's stars* | PASS | Sam's first sign-in: 0 tabs, and the sidebar shows "Star Errands". Sam stars Garden → Ann's tabs are unchanged |
| Closing a tab | PASS | "Unstar Errands" in "Starred projects" → tabs "Home". The project still exists, `starred:false` |
| Deleting a project removes its stars (Data) | PASS (API/DB) | star → 1 `project_stars` row; delete project → 0 (FK `ON DELETE cascade`) |
| *Change priority in one click* | PASS | "Priority: Normal" (word "Normal" + icon) → "Priority: High"; saved `high` and still High after reload. The row gets an inset red bar and a 600-weight title |
| Badge cycles | PASS | High → Low → Normal. A Normal row has no bar |
| Done looks done | PASS | title `line-through`, muted colour. A done High row has no red bar. See **F2** for the badge's contrast |
| Actions menu contents | PASS | menuitems "Rename, Priority, Move to, Delete". Move to lists "My tasks, Garden, Home", leaving out the current project |
| Move via the actions menu | PASS | Renew passport → Garden. Status "Moved “Renew passport” to Garden" |
| *Move by dragging* onto a project | PASS | a done High "Buy milk" dragged onto sidebar "Home" → `projectId` Home; title, priority `high` and done `true` unchanged |
| Drag onto My tasks | PASS | "Fix the tap" → `projectId null` |
| *Move several* | PASS | Select ×2 → "2 selected" → "Move selected to" → My tasks: both null. Status "Moved 2 tasks to My tasks" |
| Keyboard route for moving | PASS (move) / **FAIL focus (F1)** | Tab to "Task actions" (described by the title) → Enter → ArrowDown to "Move to" → ArrowRight → "Errands" → Enter: moved. Select via Space → "Move selected to" → Enter → arrows → Enter: moved |
| Rename from the menu | PASS | "Todo title" textbox → Enter → saved |
| Priority ▸ High from the menu | PASS | menuitemradio "High" → saved `high` |
| Double-click rename | PASS | editor focused; saved "Renamed by dblclick" |
| *Use the actions menu* (Delete) | PASS | gone from the API |
| *Phone width* (390×844, mobile + touch) | PASS | no sidebar; "Open menu" is present; tab "Home" is visible and on screen; page overflow 0. The menu lists every view with counts. Star Garden works from the menu, and choosing Garden closes the menu (tabs now Home, Garden, all on screen). Add, the Open filter, Select, Done, the priority badge, Task actions and Unstar are all within 390 px. The badge cycles; Move to → My tasks, Move selected to → Errands, and rename + delete from the menu all work. The Projects page's New project and Sign out are on screen; the project view has Rename project / Delete project. Dragging isn't available on a phone (the sidebar is in a sheet); the menu routes cover moving |
| 320 px and 200 % zoom (05 regression) | PASS | 320×700 and 720×450@2x with a 199-character title: overflow 0, no control off screen, "Open menu" present |
| New endpoints, bad input (#5/#7) | PASS | star on 999999 → 404; `abc`, `1.5`, `2^63` → 422; no cookie → 401. Move: `ids []`, 10 000 ids, `[1.5]`, `["x"]`, `projectId 2.6` or `2^63`, a missing projectId → 422 with a plain message; malformed JSON → 400; NUL title → 422. No internals in any body. `/projects/1/x` → 404 JSON |
| axe | **FAIL (F2)** | see above. Also `aria-hidden-focus` on `#root` while a Radix menu is open (Radix hides the rest of the page but leaves it focusable; the menu traps focus). *Observation*, a known Radix pattern |
| Console | PASS | no errors other than the expected 401s |

## 3. Look and structure compared with the prototype

The branch was built against the prototype as it stood at build time. Compared with that version, it matches: a top bar with the app name and star tabs with ✕, "Signed in as" and Sign out. It has a sidebar with icons and count pills (My tasks, All tasks, Projects, indented projects with stars), filter chips as pills (the selected one filled black), and an add box with a priority select and a black Add button. It has pill badges with icon and word (red/grey/blue), a red inset bar on open High rows, the ⋯ menu with Move to sub-items, and a selection bar. Differences:
1. **Against today's canonical prototype** (screenshot `prototype-canonical-1440.png`): the full-height sidebar with "Todos" at its top, the top bar over the body with an avatar, tabs inside the body, and the round single done check with select on hover are all missing (§ "Spec moved").
2. The content column is centred with a max width, which leaves a wide empty gap to the right of the sidebar. The prototype's body starts right beside the sidebar.
3. Rows are much taller: every row carries "Created by …" and "Last changed by …" lines (from change 02). On a phone, long emails wrap across four lines per row, so only about 6 tasks fit on the full-page screenshot. The prototype's rows are one line.
4. In the sidebar the star sits after the count; the prototype puts it before.
5. A project's view has "Rename project" and "Delete project" buttons under the heading (the builder's gap 5). The prototype has none.
6. A status line ("Saved “Water plants”") sits between the heading and the filters. On a phone, the reserved space leaves a gap there even when it's empty.
7. Empty lists use change 01's words ("No todos yet" etc.), not "No tasks here" (builder's gap 6; the spec wins).
8. The first view after sign-in is All tasks; the prototype opens on My tasks (builder's gap 1, unspecified).
9. The phone sidebar is a left sheet with "Todos" and ✕; there is no phone design in the prototype to compare.

Screenshots (scratchpad `screens-elysia-06/`): `desktop-1440-all-tasks.png`, `desktop-project-with-tabs.png`, `desktop-actions-menu.png` (Move to sub-menu open), `phone-390.png`, `phone-390-menu.png`, `prototype-canonical-1440.png`.

## 4. Break-the-behaviour (scratch clone, restored each time)

| # | Sabotage | Test(s) | Result |
|---|---|---|---|
| 1 | stars not scoped to the person (left join on project only, `projects.ts`) | API and browser *Someone else's stars* | **caught**: API 0/1; browser "Expected 0, Received 1" |
| 2 | cycle High → Normal instead of High → Low (`nextPriority`, `api.ts`) | *Priority at a glance — the badge cycles…* and *Change priority in one click* | **caught** by the cycle test. The scenario test (Normal → High) correctly still passes |
| 3 | a drop onto the sidebar always moves to My tasks (`Shell.tsx` `onDropTodo(id, null)`) | *Move by dragging* | **caught**: "Moved “Buy milk” to My tasks" ≠ "…to Home" |

## 5. Two-way traceability (change 06)

**Scenarios → tests (read against the assertions):** all 13 are covered, and the assertions match: *See the shell*, *Add a personal task*, *Add inside a project*, *Create a project*, *Pin a project* (API + browser, incl. sign-out/in), *Someone else's stars* (API + browser), *Filter a project*, *Change priority in one click* (incl. saved and inset bar), *Move by dragging* (title/priority/done unchanged), *Move several* (API + browser), *Use the actions menu*, *Phone width*, and projects' *One project's open work* (updated in `projects.spec.ts` for My tasks).

**MUSTs and rules with no test:**
- Dragging onto **My tasks**: only dragging onto a project is tested. It works (§2).
- Data: **deleting a project removes its stars**. It works (FK cascade, §2).
- **Focus after moving** (05 × 06). Not tested, and broken (F1).
- The Low icon (down arrow) and the Normal icon: the test only counts one `svg`.
- On a phone, only some actions are tested (move, badge, New project). The verifier covered the rest.

**Tests → spec:** every change-06 test is named after a scenario or a requirement, and the requirement-named ones trace to requirement text. That covers All tasks adding, Projects page counts, tab order and closing, the cycle and done look, keyboard moving, menu rename/priority and double-click. Some tests check behaviour that is in design.md but not on its *Built beyond the spec* list: star/unstar are idempotent with 204 and 404 for a missing project, bulk moves are all-or-nothing with 404/422, and at most 1000 ids.

**design.md "Built beyond the spec":** present. It lists view addresses, move status messages, All tasks after sign-in, and the phone sheet closing. It doesn't list the atomic, capped bulk move, the idempotent stars, or Rename/Delete project on the project view (that one is in the gap log). tasks.md: 5/5 ticked.

**Built but unspecified, seen in the browser:** duplicate project names are accepted (two "Kproj" projects were created). A move to where the task already is still bumps `version`/`updatedBy` (the same as 05's observation for an empty PATCH). The design doc says the star buttons have `aria-pressed`; the code has none, and the name switches between "Star X" and "Unstar X" instead.

## 6. Regressions 01–05

All 59 API and 86 browser tests pass from the fresh clone. The verifier's own checks: the add box, rename, retry and conflict flows still run through the new row (the menu's Rename opens change 04's editor). The 320/390/720@2x layouts have no sideways scroll. Focus after the badge, star, Delete and in-view moves is correct; **F1** covers the rest. Readiness, 401s and error bodies are unchanged.

## 7. Branch spec compared with the canonical spec

`diff -r` of `openspec/` (without design.md and tasks.md) and `ENGINEERING.md`: the branch has the spec **as of 925f8c5 (S26, 16:37)**. The canonical spec has since added:
- S28: full-height sidebar, top bar over the body only, tabs in the body, *A calm task row*;
- S29: *Account menu and theme*;
- D69: ENGINEERING motion polish.

The canonical spec also renamed 07 → 07-tables and added 08-rebuild-on-tables (the branch still has `07-declarative-project-framework`). All of these commits are 13–16 minutes after the build's last commit.

## 8. Real database, read only

- `todo_elysia`: 5 migrations (0004 `project_stars` applied). 5 todos, ids 1, 3, 4, 5, 6: the same ids as the 02–05 baseline. Now 1 done and 2 in projects. 2 projects, 1 user, 3 sessions, 0 stars.
- `todo_elysia_dev`: 17 todos, 3 projects, 8 users, 1 star.

Neither was written. The builder's `docs/progress.md` wasn't needed for this, and the counts are recorded only as a baseline.

## 9. Timeline (commit times; the builder was a sub-agent with no transcript)

| Event | Time (+0530) | From the first commit |
|---|---|---|
| Worktree/branch `claude/elysia-layout` created from 39fb408 | 16:30:13 | −2 m 32 s |
| First commit 9761444 (change 06 design) | 16:32:45 | 0 |
| 560130b server (stars, bulk move, view addresses) | 16:35:01 | +2 m 16 s |
| 49810fe WIP UI + d3af252 spec merge | 16:38:27 | +5 m 42 s |
| **9736810** change 06 UI, shadcn/ui + Tailwind | 17:07:45 | **+35 m 00 s** |
| **242f718** progress and spec gaps | 17:11:17 | **+38 m 32 s** |

Earlier, the same builder worked on the framework version of change 06 in `claude/elysia-06` (design 330bd6c 16:12, "WIP… paused for layout change" 30f9f9a 16:15). None of that code is in this branch. Output tokens and tool time: not available.

## 10. Cleanup (#15)

- The verifier's server, dev API and dev Vite were stopped, and their ports were checked free.
- `todo_elysia_t_v06a` and `todo_elysia_t_v06b` were dropped, and the scratch clone was removed.
- `todo_elysia_t_31bdb4d33c86` already existed **before** this verification started and was not the verifier's, so it was left in place. The owner may want to check where it came from.
