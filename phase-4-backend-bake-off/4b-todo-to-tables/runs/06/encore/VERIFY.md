# Encore change 06 (App layout and look) and two follow-ups: verification

- Date: 2026-09-29
- Source: `featherbase-stack-implementations/encore`, branch `claude/encore-fix05`, HEAD **c03109e** ("Progress: follow-ups and change 06"). Confirmed on the branch ref and in the clone. The follow-ups are **f443219**. Change 06 is **dbbdfee** plus 5286e48 (which drops unused generated components).
- Fresh clone: `scratchpad/verify-encore-06` (it did not exist before). Nothing was built beforehand. It was removed at the end with a clean status. Encore gave it local app id **`nyux2`**, so it had its own Encore databases.
- Environment: Node 24.12.0, Encore CLI v1.58.6. Every docker and encore command ran with `DOCKER_CONFIG=secrets/docker-anon`. The shared Encore daemon (pid 50227) was not restarted. The host admin login was used only for `npm run test:migrate`, which makes and drops its own `todo_encore_t_*`, and for read-only snapshots of `todo_encore` / `todo_encore_dev`.
- Ports: `npm run serve` ran on OS-picked **55919**. Its listener is the shared Encore daemon, which was left alone; only my own `encore run` was stopped. Vite dev ran on OS-picked **58990**. The browser tests pick their own port. The previews on 8101, 8103 and 8113 were never touched.
- Browser: Playwright 1.63 + Chromium from the clone. Controls were found by role and exact accessible name. axe-core came from the clone's `@axe-core/playwright` and ran with tags wcag2a/aa, 21a/aa and 22aa (the same set used for Adonis and Elysia). Scripts and JSON results are in `scratchpad/v6e/`: `v06.mjs` (first pass), `v06b.mjs` (focus, lost add, theme, motion), `v06c.mjs` / `v06d.mjs` (axe, phone, sizes, #17), `reg.mjs` (01–05 spot checks), `dev.mjs`, `back.mjs`.
- Specs: the branch's `openspec/` (without design.md and tasks.md) and `ENGINEERING.md` are **identical** to the canonical `spec/` (`diff -r` is empty). That includes S28, S29 and D69.

## Verdict: **NOT YET**, three small FAILs

Every change-06 scenario passes in a real browser with two users. So does every S28/S29 point I measured: placement, the calm row, the account menu, light by default, remembered, no flash, and reduced motion. The suite is green from a fresh clone: 42 server, 4 migration and 102 browser tests. The React 19 / Tailwind 4 upgrade did not regress 01–05 (suite plus 11 browser spot checks). Follow-up 2 (lost add reply) holds in every retry case I tried. Follow-up 1 (focus after sign-in) holds except for one path, which is part of F1.

### F1: focus lands on nothing after four keyboard actions (05 *Everything by keyboard*: "focus MUST land on a sensible, enabled control, never on nothing")

`document.activeElement` is `BODY` after each of these. It was checked twice, 1.2 s and 1.5 s after the action:

| Action (keyboard) | Result | Focus |
|---|---|---|
| **Closing a tab**: "Unstar Errands" in "Starred projects", Enter | tab gone, project kept | **BODY** |
| Closing the last remaining tabs (Home, then Garden) | tabs gone | **BODY**, BODY |
| **Task actions → Move to ▸ Home fails** (connection reset) | "Not saved: couldn't reach the server." + Retry shown | **BODY** |
| **Select + Move selected to ▸ Home fails** (connection reset) | same message + Retry, selection kept; Retry then moves it | **BODY** |
| **Sign in while the address is `#/projects`** (you signed out from the Projects page) | Projects page shows | **BODY** |

Why each happens:
- The tab's ✕ calls `star(id, false)` with no focus target.
- A move that leaves the view sets `menuMovesFocus`, so the menu doesn't return focus to its button. On failure `change()` shows the error but moves focus nowhere.
- `moveSelected` returns on the first failure before `focusNext(NEW_TODO)`, and its menu always prevents focus return.
- The sign-in fix focuses `#new-todo-title`, which doesn't exist on the Projects page.

The successful paths are all fine (§5). None of these five paths has a test. Tab close by keyboard is the same class Elysia's first round failed on (runs/06/elysia/VERIFY.md F1).

### F2: sidebar star buttons fail WCAG 2.2 target size (axe `target-size`, 2.5.8)

Each project's star in the sidebar ("Star Garden", "Unstar Home"…) is **20×20 px** (`size-5`, absolutely positioned inside the project's link row), so the spacing exception fails too. axe with the WCAG 2.2 AA tags reports 1 violation with **3 nodes** (one per project star) on:
- every desktop page, in light and in dark: My tasks, All tasks, Projects, a project, a selection active, the account menu open, the actions menu open;
- the phone sheet ("Open menu"), in light and in dark.

With the sheet closed, phone All tasks has 0 violations. The tab ✕ is also 20×20, but axe passes it on spacing. The builder's axe test uses `new AxeBuilder({ page })` with default rules, which leave `target-size` off. That is why the README says "no violations". This is the same class as Adonis 06 F1. As there, no spec names a WCAG level, so the owner may rule it an observation. The fix is `size-6` or larger.

### F3: Back is trapped after a project is deleted, or when a link names a missing project

Views live in the hash. A route to a project that no longer exists redirects with `go({kind:"projects"})`, which **pushes** a new history entry (`window.location.hash = …`). Pressing Back returns to `#/projects/<gone>`, which redirects and pushes again.
- Reproduced: My tasks → All tasks → Projects → new project "Gone…" → Delete project. Then **Back ×5 → `#/projects` Projects each time**; Back never reaches All tasks or My tasks. The control run without the delete goes back to All tasks, then My tasks.
- Same with a stale link `/#/projects/999999`: Back ×2 stays on Projects.

Otherwise Back and Forward work, and reload keeps the view (§6). "Back works" is the builder's own "Built beyond the spec" item, and the brief asked for it to be checked. The owner may treat this as an observation because the spec doesn't require it. The fix is `history.replaceState` / `location.replace` for redirects.

## 1. README from a fresh clone (checklist #1–3, #8)

| Step | Exit | Time | Result |
|---|---|---|---|
| `npm ci` | 0 | 3 s | "4 vulnerabilities (3 moderate, 1 high)" (observation) |
| `npx playwright install chromium` | 0 | 1 s | already present |
| `npm run build` | 0 | 4 s | |
| `npm run check` | 0 | 4 s | tsc ×3, eslint, "contract is up to date" |
| `encore test` | 0 | 6 s | **42 passed** (6 files), up from 37 |
| `DATABASE_URL=<admin> npm run test:migrate` | 0 | 1 s | **4 passed**; no `todo_encore_t_*` left |
| `npm run test:e2e` | 0 | 69 s | **102 passed**, up from 83 |
| `API_PORT=55919 npm run serve` | running | ~3 s | `/ready` 200 `{"ready":true,"schemaVersion":5}`, `/todos` 401 |

- `git status --porcelain` showed 0 lines after every step, after the dev run, and after each sabotage was restored and rebuilt.
- **Dev (#2):** `WEB_PORT=58990 API_PORT=55919 npm run dev` → Vite ready. In the dev UI: sign in → add → Dark → Projects → reload. It stays on Projects, stays dark, and Tailwind is applied. The only console errors were the expected 401s.
- **Stop and restart (#8):** SIGTERM to my `encore run` freed the port in **0.07 s**. Restarting on the same port gave `/ready` in about 2 s. The data was unchanged: Ann's 42 todos, stars `[2,1]`, and her session cookie still valid.

## 2. Change-06 scenarios in the browser (Ann and Sam, 1440×900)

| Requirement / scenario | Result | Evidence |
|---|---|---|
| *See the shell* | PASS | After sign-up the first view is My tasks (no hash). Sidebar links in order: My tasks, All tasks, Projects, Errands, Home, Garden. Counts: open for My tasks / All tasks / each project; the Projects entry shows the number of projects ("3 projects"), as the prototype does |
| *Create a project* | PASS | Projects → New project → "New project title" → Create project, three times. Each appears in the "Projects" list and the sidebar. Focus stays in "New project title" |
| *Add a personal task* | PASS | "Book dentist" in My tasks → `projectId null`; All tasks labels it "My tasks" |
| Adding in All tasks | PASS | → `projectId null` |
| *Add inside a project* | PASS | "Buy milk" in Errands → Errands' id |
| Projects page counts, choosing a project | PASS | "Errands 1 open · 0 done", "Home 2 open · 1 done", "Garden 0 open · 0 done". Choosing Home shows its 3 tasks |
| *Filter a project* / *One project's open work* | PASS | Home: "All 3 / Open 2 / Done 1". Open is `aria-pressed=true` and shows only the 2 open tasks |
| Filters above every list | PASS | My tasks, All tasks, Errands: title y92 < filters 132 < add box 172 < list 216 |
| *Pin a project* | PASS | Star Home (sidebar), Errands (Projects page), Garden (project header) → tabs "Home, Errands, Garden" in star order, and the star has `aria-pressed=true`. A tab opens its project. Sign out (account menu) → sign in → same tabs |
| *Someone else's stars* | PASS | Sam's first sign-in has no tabs. Sam stars Errands → Sam sees [Errands] (`GET /stars` = [Errands' id]). Ann after reload still has Home, Errands, Garden |
| Closing a tab | PASS (focus: **F1**) | Unstar Errands → tabs Home, Garden; Errands still exists |
| *Change priority in one click* | PASS | "Priority: Normal" → "Priority: High". Saved `high`, still High after reload. The row gets an inset red bar (`oklch(0.6 0.2 27) 3px 0 0 0 inset`) and a 500-weight title |
| Badge cycles | PASS | High → Low (`lucide-arrow-down`) → Normal (`lucide-minus`) → High (`lucide-flag`); word + icon |
| Done looks done | PASS | Title `line-through` and muted. A done High row has no bar. The badge stays at opacity 1 with a dashed border (design.md says "dimmed"; it isn't, which is why contrast passes) |
| Actions menu contents | PASS | menuitems Rename, Priority (sub-menu: radio Low/Normal/High), label "Move to" with My tasks and every project except the current one, Delete |
| Move via the actions menu | PASS | → Garden. Status "Saved.". Focus → Task actions |
| *Move by dragging* | PASS | A done High "Buy milk" dragged onto sidebar Home → Home; title, priority and done unchanged |
| Drag onto My tasks / All tasks | PASS | My tasks → `null`. All tasks is not a drop target (nothing changed) |
| *Move several* | PASS | Two selected → "2 selected" → Move selected to → My tasks: both `null` |
| *Select several* (calm row) | PASS | Nothing selected: no row shows Select (`checkVisibility`). Hover shows it on that row only. Ticking one shows it on every row. Clear hides them again, and focus → "New todo title" |
| One round done check | PASS | one `Done` per row, `border-radius` full, 18 px |
| *Use the actions menu* (Delete) | PASS | gone from the API; focus → the next row's Task actions |
| Rename from the menu, Priority ▸ Low, double-click rename | PASS | all saved; focus → that row's Task actions |
| Initials | PASS | `ann.lee-…` → "AL". `sam-m0c7j` → "SM" (the rule takes the first letters of the first two letter-runs) |
| Console | PASS | only the expected 401s and my own forced connection resets |

## 3. S28: placement (bounding boxes, 1440×900)

| Point | Result | Measured |
|---|---|---|
| Sidebar full height from the top left | PASS | `[data-slot=sidebar-container]` x0 y0 w256 h900 |
| App name at its top | PASS | "Todos" inside the Views nav at (8, 8) |
| Top bar beside the sidebar, over the body only | PASS | `header` x256 y0, right edge 1440; not inside the sidebar |
| Account button in the top bar | PASS | x1392 y8, 32×32, fully round |
| Tabs in the body, above title → filters → add box → list | PASS | tabs nav inside `main` at y48; title 137 → filters 177 → add 217 → list 261 |
| Sidebar after scrolling | not measured | My scroll probe ran on a page too short to scroll. shadcn's container is the fixed, `h-svh` one |

## 4. S29 and D69: account menu, theme, motion

| Point | Result | Evidence |
|---|---|---|
| Light by default | PASS | no `dark` class; body `oklch(1 0 0)`; the "Light" radio is checked |
| Menu: email, light/dark, Sign out | PASS | "Signed in as <email>", `menuitemradio` Light/Dark, `menuitem` Sign out |
| *Switch to dark*: instant | PASS | `html.dark`, `color-scheme: dark`, body `oklch(0.145 0 0)` while the menu is still open. Escape returns focus to Account |
| Remembered on this browser | PASS | cookie `theme=dark`, Path=/, SameSite=Lax, **365 days**. Reload → dark. New page (`#/projects`) → dark. Sam's browser stays light |
| **No flash** | PASS | New pages with the cookie on `/#/my-tasks`, `/#/projects` and `/`: an init script recorded `dark|dark` when `<body>` was inserted and `dark` + dark background at the first frame. It comes from a blocking inline script in `index.html` (the server sends plain `<html lang="en">`; the builder's test holds the app JS back and still sees `dark`) |
| Sign-in page follows the theme | PASS | dark with the cookie |
| Reduced motion (D69) | PASS | Normal: row fade-in `0.2s enter`, row / select box / avatar transitions 0.15 s. With `reducedMotion: reduce`: all `1e-05s`, animation `none` |

## 5. Focus, and the two follow-ups

**Focus after change-06 actions** (keyboard, pointer parked away from menus, settled 1.2 s + 0.3 s):

| Action | Focus |
|---|---|
| Task actions → Move to ▸ Garden from My tasks (the row leaves) | next row's `Task actions` |
| Same from All tasks (the row stays) | that row's `Task actions` |
| Select (Space) → Move selected to ▸ Garden | `New todo title` |
| Moving the only task out of a project | `New todo title` |
| Priority badge (Enter) | stays on the badge |
| Delete from the menu | next row's `Task actions` |
| Star from the sidebar | the same button, now "Unstar Home" |
| Deleting a project from its view | `New project` |
| Closing a tab, a failed Move to, a failed Move selected, sign-in onto Projects | **BODY (F1)** |

**Follow-up 1, focus after sign-up or sign-in:**

| Path | Focus |
|---|---|
| Sign-up (mouse), sign-up by keyboard (Enter on Create account) | `New todo title` |
| Sign-in (mouse), sign-in by Enter in Password, from My tasks | `New todo title` |
| Sign-in landing on a project (`#/projects/2`) | `New todo title` |
| Sign-in landing on Projects (`#/projects`) | **BODY (F1)** |

Only the sign-up path has a test (`users.spec.ts` "After creating an account…"). *Observation:* after Sign out, focus is on BODY (the sign-in form replaces the page). That is not one of 05's listed actions.

**Follow-up 2, lost add reply.** A "lost" reply used `route.fetch()` then `abort('connectionreset')`, so the add really reached the server. Counts come from `GET /todos`.

| Case | Server ends with | UI |
|---|---|---|
| Lost, then Enter | **1** (was 1 already after the loss) | 1 row, "Saved.", field cleared |
| Lost, then Retry | **1** | focus → New todo title |
| Lost twice in a row, then Enter | **1** | |
| Never reached the server, then Enter | **1** (0 before) | |
| Reply delayed 2 s: Enter ×3 and an Add click while waiting | **1** | "Saved." |
| Lost after a 1.5 s delay, Enter during the wait, Enter after | **1** | |
| Two submits in the same tick | **1** | |
| Lost, switch to All tasks (field kept), Enter | **1** | |
| Lost, **change priority to High**, Enter | **2** (normal + high) | list shows 1 until reload |
| Lost, **fix a typo in the title**, Enter | **2** | list shows 1 until reload |

The first eight cases are fixed. The last two are new requests by design (the key follows title + priority + project), so they are recorded as UX point U7 rather than a FAIL.

## 6. Views in the hash

- `#/my-tasks`, `#/all-tasks`, `#/projects`, `#/projects/<id>`. Tab and sidebar links carry real `href`s.
- Reload on `#/projects/3` → Garden. Back → Projects → My tasks, and Forward → Projects: PASS.
- A project that is missing or deleted → Projects, but then Back is trapped (**F3**).
- `GET /projects/3` typed as a path answers the API's 405 with an empty body. That is expected, since paths belong to the API (design.md).

## 7. Phone and narrow widths

| Check | Light | Dark |
|---|---|---|
| 390×844, mobile + touch: "Open menu" at (12, 10), sidebar hidden, tabs x12–378, Account x346–378, overflow 0, no control off screen | PASS | PASS |
| The sheet lists every view, and choosing Garden closes it | PASS | PASS |
| axe All tasks / sheet open | 0 / **F2** | 0 / **F2** |
| By touch: add, badge (→ high), Select + Move selected to → Errands, account menu on screen (x138–378), Unstar tab reachable | PASS | — |
| Select boxes on touch (`pointer: coarse`): shown on every row | U3 | U3 |
| 390 without touch: Select hidden until hover/focus | PASS | — |
| 320×700 and 720×450 @2x: no sideways scroll, no control off screen | PASS | — |

Rows are 109 px tall on a phone: title plus "Created by …" and "Last changed by …" wrap across 4 lines (U6).

## 8. axe summary (WCAG 2.2 AA tags)

| Page (done rows of every priority, two-digit counts, 2 tabs) | Light | Dark |
|---|---|---|
| My tasks, All tasks, Projects, Home, selection active, account menu, actions menu | target-size ×3 (**F2**) | target-size ×3 (**F2**) |
| Phone All tasks | 0 | 0 |
| Phone sheet open | target-size ×3 (**F2**) | target-size ×3 (**F2**) |

No colour-contrast failures. That includes done badges, two-digit count pills and dark mode (the problems Elysia had). Sizes measured: tab ✕ 20×20, sidebar star 20×20, badge 57–60×22, Done 18×18, Task actions 28×28, Account 32×32. No `aria-hidden-focus`: the menus are non-modal (the builder's choice, noted in progress.md).

## 9. API probes (#5, #7, #19)

- **Stars:** no cookie → 401. `PUT /stars/<id>` twice → 200 (idempotent). `999999`, `1.5`, `0`, `-1`, `2147483648`, `2^63` → 404 "project not found". `abc`, `1e400` → 400. `DELETE` of an unstarred or missing id → 200 no-op (documented). Wrong method → 404. Deleting a starred, empty project → its star goes away. Deleting a project with todos → 400 "This project still has todos…".
- **Moving (PATCH `projectId`):** `1.5`, `2147483648`, `999999` → 400 `failed_precondition` "That project doesn't exist any more.". `"x"` → 400. A valid move → 200 with only `projectId` and `version` changed.
- **NUL titles** (todo add, todo rename, project) → 400 `invalid_argument`.
- **No 500 anywhere.** The only extra text is Encore's parser/route text in `internal_message` (for example "expected value at line 1 column 1"), unchanged from change 01's observation O3. No SQL and no stack traces. The contract check passes, and no validation body became a 500.

## 10. Break-the-behaviour (scratch clone; restored and rebuilt after each)

| # | Sabotage | Test | Result |
|---|---|---|---|
| 1 | stars not scoped to the person (`GROUP BY project_id`, no `user_id`), `todo/stars.ts` | `encore test todo/stars.test.ts`; e2e "Someone else's stars" | **caught** by both: unit 1 failed / 4 passed; e2e "Expected 0, Received 1" |
| 2 | no pre-paint script in `index.html` | "Switch to dark" | **caught**: `html` class "" while the app JS is held |
| 3 | select box always visible (`invisible` → `visible`), `TaskRow.tsx` | "Select several" | **caught**: expected hidden, got visible |
| 4 | a lost add never reuses its key (`same ? newKey() : newKey()`), `Workspace.tsx` | "The reply is lost and I press Enter again: one todo" | **caught** (+1 todo) |
| 5 | no focus after sign-in (the `justSignedIn` effect removed) | "After creating an account, focus is on the new todo title" | **caught** |

*Note:* my first versions of 1 and 4 were invalid. 1 broke the SQL (500s), and 4 didn't compile, so the e2e ran the old `web/dist` and passed. The builder's progress.md warns about exactly this. Both were redone as above.

## 11. Traceability

**Scenarios → tests (by assertions):** all 15 change-06 scenarios have a test named after them, and the assertions match. *See the shell* checks bounding boxes, counts, initials and roundness. *Switch to dark* checks instant change, pre-paint with the JS held, a new page, and another browser. *Pin a project* covers sign-out/in and closing a tab. *Someone else's stars* has API and browser versions. *Move by dragging* checks the whole todo unchanged and also covers My tasks. *Select several* includes the Shift+Tab route. *Phone width* covers views, a tab, badge, move and unstar. Also in `todo/stars.test.ts`: pin, someone else's, unstar, project deleted, missing project.

**MUSTs and behaviours with no test:**
- Focus after closing a tab, after a failed move or move-selected, and after a keyboard Move to (**F1**). Keyboard moving is untested as a whole, though it works.
- Target size (**F2**): the axe test runs without the WCAG 2.2 rules.
- Back after a redirect (**F3**). Back and reload in general are also untested.
- Reduced motion (D69). It works (§4).
- The account menu on a phone. It works (§7).
- Touch behaviour of the select box (the builder says so, in gap 25).
- Sign-in focus: only the sign-up path is tested.
- "Come back later": the 365-day cookie isn't asserted (a new page in the same context is).

**Tests → spec:** every new test is named after a scenario or quotes requirement text: "Move from the actions menu", "Priority from the actions menu, and rename by double-clicking", "Done tasks look done…". Earlier tests were moved to the new controls; the only expected value changed is focus after rename, from Rename to Task actions, which this change's design.md records.

**design.md "Built beyond the spec" (#12):** present, with 9 entries (hash views, starring from the Projects page and header, Rename/Delete project, Priority in the menu, `aria-pressed` stars, star rollback, the phone sheet closing, the drop highlight, touch select boxes). Not listed: moving several as separate requests that stop at the first failure (in Trade-offs), the Projects count being the number of projects, and a redirect to Projects for a missing project. tasks.md is 5/5 ticked.

## 12. Regressions 01–05

- The full suites pass from a fresh clone (§1).
- Browser spot checks through the new layout (`reg.mjs`, **11/11**):
  - wrong password: message, focus on Sign in;
  - add by keyboard: one todo, "Saved.", focus on New todo title;
  - priority chosen before adding, which resets to Normal after;
  - Sam's change → "Created by Ann · Last changed by Sam";
  - Done by keyboard under Open → focus on the next Done;
  - competing edits → "Their title: …", focus on Save mine anyway, and Save mine anyway works;
  - 201 characters refused with `aria-invalid`;
  - Escape cancels a rename → Task actions;
  - deleting a project with todos is refused, and focus stays on Delete project;
  - an empty project shows "No todos yet.";
  - lost rename reply then a new title → stored, "Saved.";
  - visible 2 px focus outline.
- Not repeated by hand: the database-outage walk (the e2e suite stops the e2e container) and the upgrade from 01. Migration 5 only adds `stars` (§14).

## 13. UX points (owner's call; none counted as a FAIL)

1. **Gap 21, "My tasks" in a shared list.** My tasks shows *every* project-less task. Sam's My tasks lists Ann's "Book dentist". That follows *Rules at a glance* literally ("My tasks = tasks with no project"), but the subtitle "Personal tasks, not in a project" and the name mislead until personal lists arrive.
2. **Gap 23, the account button's name is "Account".** Elysia uses "Account" and Adonis "Account menu". ENGINEERING's shell-name list has no entry for it; adding one would align the stacks.
3. **Gap 25, select boxes always visible on touch screens** (`pointer: coarse`). Seen at 390 with touch: every row shows a square Select box beside the round Done check, which is the two-checkbox row S28 set out to remove. The literal spec says "only when I hover or focus". But hover doesn't exist on touch, and the alternative, an invisible tappable target, is worse. The builder raised it with proposed wording and listed it under Built beyond. It is recorded as a UX point, not a FAIL.
4. **Gap 26 and checklist #14, the README table.** The branch *does* contain `openspec/changes/06-app-layout/`, identical to the canonical one. What's stale is the README's "Product evolution" table: row 6 links `06-declarative-project-framework` (absent), and rows 7–8 are missing. The canonical `spec/README.md` already has the corrected rows (6 App layout, 7 Tables, 8 Rebuild on tables). So the builder's "doesn't exist" is right about the link, but the fix is to take the canonical table, not to leave it (Adonis had the same).
5. Plain Tab skips the Select box (`visibility: hidden`). It is reached by Shift+Tab from Done, which is tested. Adonis reaches it by forward Tab.
6. **Layout against the prototype.** At 1440 the content is a centred `max-w-4xl` column, so there is a 168 px gap after the sidebar (the prototype's body starts beside it). The always-reserved status line leaves about 40 px of blank space between the tabs and the title. Rows are two lines (created/changed by) and four on a phone; the prototype's rows are one line. Otherwise it follows the prototype: sidebar icons, the star before the count, pill filters, black Add, badges with icon + word, the red inset bar, the ⋯ menu.
7. A lost add, then changing the priority or fixing the title and pressing Enter, makes 2 todos, and the list shows 1 until reload (§5).
8. **#17, counts while loading or failed:** the sidebar shows 0 for every count and the filters show no numbers, both while loading (with "Loading todos…") and after a failure (with "Couldn't load todos.").
9. design.md says a done badge is "dimmed"; it is dashed at full opacity.
10. `npm ci` reports 4 vulnerabilities (3 moderate, 1 high).

## 14. Framework vs hand-rolled (checked against FRAMEWORK-USAGE.md, #13)

| Capability (change 06) | FRAMEWORK-USAGE says | Code |
|---|---|---|
| Star endpoints | native `api()`, migration 5 | matches: `todo/stars.ts` (`GET/PUT/DELETE /stars…`, `auth: true`), `stars` table with cascading FKs; Encore validation gives 400 for `abc` |
| Component library | shadcn/ui through its CLI | matches: `components.json`, `src/components/ui/` = button, checkbox, dropdown-menu, input, separator, sheet, sidebar, skeleton, tooltip |
| React 19 / Tailwind 4 | required by the shadcn CLI | matches (`@tailwindcss/vite`, react 19.3) |
| Views | custom hash hook | matches: `src/route.ts`, 47 lines (and the source of F3) |
| Drag to move | custom HTML5 DnD | matches: `DRAG_TYPE`, drop targets in `AppSidebar.tsx` |
| Theme | custom cookie + pre-paint script | matches: `index.html` inline script and `src/theme.ts` |
| Contract / client | native generator, custom finishing | `/stars` is in the committed contract; `npm run check` confirms it is current |

*Observation:* shadcn has Select, Badge and Tabs, but the priority chooser is a native `<select>`, and the badge, tabs and star buttons are hand-rolled. 5286e48 removed the generated `select` and `badge`. The look is still consistent, so this is a judgement call on "Build the browser UI with shadcn/ui components". Encore itself adds nothing to this change beyond `api()`, the migration and the generated client; the change is almost entirely browser code.

## 15. Real databases (read only)

- **`todo_encore`**, before and after this run (row checksums identical):
  - schema_migrations **5**, not dirty; 6 tables;
  - **4 todos** (ids 1, 2, 3, 5; 1 and 3 done; 3 high; no project; version 1);
  - 0 projects, 1 user (`alex@example.com`), 1 session, **0 stars**.
- This matches the version-4 baseline in runs/02-05/encore/VERIFY.md (todos 1, 2, 3, 5; id 4 deleted; 1 and 3 done; 3 high). So the builder's migration to 5, whose own before-snapshot failed, only added the empty `stars (user_id, project_id, starred_at)` table.
- **`todo_encore_dev`**: no tables, before and after. (Encore's development data lives in its Docker Postgres.)

Neither database was written.

## 16. Timeline (builder sub-agent transcript `agent-abce99cc…`, times +0530)

| Event | Time |
|---|---|
| Builder starts (03–05 fixes) | 19:12:44 |
| dcf02f9 fixes / 6222380 progress / handback | 19:26:35 / 19:30:32 / 19:30:39 |
| Coordinator message: 03–05 accepted, do the two items then 06 (the only incoming message; no owner messages) | 19:42:22 |
| **f443219** two follow-ups | 19:44:43 (+2 m 21 s) |
| **dbbdfee** change 06 | 20:23:57 (+41 m 35 s) |
| 5286e48, **c03109e** progress | 20:24:14, 20:27:50 |
| Handback + SendMessage "ready at c03109e" | 20:27:59 / 20:28:10 (**+45 m 48 s**) |

- Output tokens as recorded in the transcript's usage fields: 5,482 overall, 3,450 after 19:42. This probably excludes thinking.
- Tool time after 19:42: setup/build/test commands 20 m 02 s, everything else 4 m 24 s. Before it: 6 m 37 s and 2 m 14 s.
- The canonical S28, D69 and S29 (17:24–17:27) were merged (1f2e17b, 19:12) before the build, so there was no spec drift.
- Verification ran from about 20:29 to 21:00.

## 17. Cleanup (#15)

- Stopped my `encore run` (55919 is free) and my Vite (58990 is free). The daemon and the previews on 8101, 8103 and 8113 were untouched.
- Deleted Encore namespace `e2e` for app `nyux2`, and removed its containers `sqldb-nyux2-{default,e2e,test-default}-…`, its named volumes, and the one anonymous volume left behind by the e2e container (traced to it through `docker events`). `docker ps -a`, the volume list and the network list are **identical** to the snapshot taken before the run.
- Host databases: only `todo_encore` and `todo_encore_dev`, both unchanged. No `todo_encore_t_*` is left.
- The clone was removed. Screenshots are in `scratchpad/screens-encore-06/`:
  - `desktop-1440-{light,dark}.png`, `desktop-1440-all-{light,dark}.png` (full page), `desktop-1440-projects-{light,dark}.png`;
  - `desktop-account-menu-{light,dark}.png`, `desktop-actions-menu-{light,dark}.png`, `desktop-selection-{light,dark}.png`;
  - `phone-390-{light,dark}.png`, `phone-390-menu-{light,dark}.png`, `phone-390-account-menu.png`;
  - `prototype-1440.png` (the approved prototype, for comparison).
