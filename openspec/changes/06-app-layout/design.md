# Design

## Context

Changes 01–05 built a single page: a title field, a projects bar and a list,
styled with ~200 lines of hand-written CSS. This change gives the app the
shell of the owner-approved prototype (`prototype.html`): a top bar with
starred projects as tabs, a sidebar (My tasks, All tasks, Projects and each
project with its open count), a Projects page, filter chips, a priority badge
that cycles, a ⋯ actions menu, moving tasks (menu, drag, several at once) and
a phone layout. The server gains per-person stars and a bulk move; everything
else on the server is unchanged.

## Decisions

### Component library: shadcn/ui on Tailwind CSS v4

- Tailwind CSS v4 through its official Vite plugin (`@tailwindcss/vite`); the
  theme (colours, radius) is CSS variables in `src/web/styles.css`, tuned to
  the prototype's neutral palette.
- shadcn/ui is not a package: its CLI (`shadcn add …`) copies each component's
  source into `src/web/components/ui/`, where it is committed and owned by the
  app. Used: Button, Badge, Checkbox, DropdownMenu (with sub-menus and radio
  items), Sheet (the phone sidebar), Input, Separator. They sit on Radix
  primitives, which bring keyboard handling, focus management and ARIA roles
  (menu, menuitem, checkbox, dialog). Icons are `lucide-react`, shadcn's
  default set. `components.json` records the setup, and the `@/` import alias
  points at `src/web/`.
- The native `<select>` stays for "New todo priority": a real select is the
  most robust keyboard and screen-reader control, and shadcn's
  `native-select` styles it.

### Views and addresses

| View | Address | Shows | A task added here goes to |
|---|---|---|---|
| All tasks (after sign-in) | `/` | every task, each labelled with its project or "My tasks" | no project |
| My tasks | `/my-tasks` | tasks with no project | no project |
| Projects | `/projects` | every project with open and done counts; New project | — |
| A project | `/projects/:id` | that project's tasks; Rename, Delete, Star | that project |

- A small `useView` hook over the History API (`pushState`/`popstate`) maps
  addresses to views; reloading keeps the view and Back works. No router
  library: four fixed views don't need one.
- The server answers those four paths with the built `index.html`
  (`@elysiajs/static` serves files only); any other unknown path is still
  404 `{error}`. The Vite dev server already falls back to `index.html`.
- All tasks is the view after sign-in (the spec doesn't say which). It is the
  shared list of changes 01–05, so nothing anyone had disappears from the first
  screen.
- Filters (All, Open, Done with counts) sit above every task list and reset
  to All when the view changes.

### Shell

- **Top bar** (`header`): the app name "Todos" (the page's `h1`, as before),
  a `nav` "Starred projects" with one link per starred project and an
  "Unstar <project>" close button, then "Signed in as …" and Sign out. Each
  view's name is its `h2`.
- **Sidebar** (`nav` "Sidebar"): links My tasks, All tasks, Projects, then
  each project. The current view has `aria-current="page"`. Counts are shown
  next to each entry and tied to it with `aria-describedby` ("2 open"), so
  the accessible name stays the bare name the engineering rules ask for.
- **Phone** (below 768 px): the sidebar is hidden and an "Open menu" button
  in the top bar opens it in a Sheet (a Radix dialog: focus trapped, Escape
  closes, focus returns). Choosing a view closes it. The tabs row scrolls
  sideways inside the top bar, so the page itself never does.

### Stars

- Table `project_stars (user_id, project_id)`, primary key on both, each
  foreign key `ON DELETE CASCADE`. Migration 0004 (Drizzle) adds it; no
  existing row changes.
- `Project` responses gain `starred`, for the person asking. `PUT` and
  `DELETE /api/projects/:id/star` answer 204 and are idempotent (a repeat
  changes nothing), so a double click can't flip it back.
- Star buttons ("Star Home" / "Unstar Home", `aria-pressed`) are on each
  project's sidebar entry, its row on the Projects page and its view heading.
  Stars live in the database, so they follow the person across sign-ins and
  browsers.

### Tasks in the list

- A row: Select (checkbox), Done (checkbox), the title (double-click to
  rename), the project label in All tasks, the priority badge, and
  "Task actions" (⋯).
- **Priority badge**: a button named "Priority: High" etc., with an icon and
  the word (flag / minus / down arrow), so colour is never the only signal.
  Choosing it saves the next level, Low → Normal → High → Low, and shows it at
  once; a failed save puts it back and says so on the row.
- **Open high-priority rows** have a red bar on their left edge (an inset
  box-shadow) and a bold title. Done rows have a struck-through, muted title.
- **Actions menu** (shadcn DropdownMenu): Rename, Priority ▸ (Low / Normal /
  High as radio items), Move to ▸ (My tasks and every other project), Delete.
  Rename opens the same inline editor as before (change 04's conflict, retry
  and "gone" handling, change 05's focus and error ties); afterwards focus
  returns to the row's Task actions button, which replaced the Rename button.
- **Moving several**: ticking Select on rows shows a bar "N selected" with
  "Move selected to" (a menu of My tasks and the projects) and Clear. The move
  is one request, `POST /api/todos/move {ids, projectId}`, in one
  transaction: all move or none (404 if any id is gone, 422 if the project
  doesn't exist).

### Drag and drop, and its keyboard route

- Rows are `draggable` (the native HTML drag-and-drop API); the sidebar's
  My tasks and project entries are drop targets that highlight while a task
  is over them. Dropping moves the task (a PATCH of `projectId`), and the
  status line says where it went.
- Dragging is mouse-only by nature. The keyboard route to the same result is
  the row's actions menu, **Move to ▸**, and for several tasks Select plus
  **Move selected to**; both are reachable by Tab, Enter and the arrow keys
  (Radix menus). No drag library: native DnD covers dropping on a list of
  targets, and the keyboard route is a menu rather than a keyboard drag, which
  is easier to follow with a screen reader.

### Feedback round (owner and verifier, 2026-09-29)

- **Placement.** The sidebar runs the full height with the app name (the
  page's `h1`) at its top. To its right, a top bar over the body only holds
  the account button. Inside the body, from the top: the starred-project
  tabs, the view's title with its filter chips on one row, the status line,
  the add box and the list. The body fills its width; nothing is centred
  with a gap beside the sidebar. On a phone the top bar also holds Open menu
  and the app name, so there is still exactly one visible `h1`.
- **A calm row.** One visible checkbox per row: Done, drawn round. Select is
  transparent (`opacity: 0`), not hidden, until the row is hovered or
  focused, or while anything is selected. Transparent keeps it in the tab
  order, and reaching it by keyboard shows it. Who created and last changed a
  task sit on one muted, single-line row after its project, left out below
  640 px.
- **Sidebar entries** read name, star, count, as in the prototype. The count
  is outside the link but still its description.
- **Project actions.** Rename project and Delete project are in a ⋯ menu on
  the project's heading ("Project actions"). Choosing Rename moves focus to
  the name field, and closing it returns focus to the menu button.
- **Account menu and theme.** A round avatar ("Account", initials from the
  email's first two lettered words) opens a menu: the email, Theme (Light /
  Dark radio items) and Sign out. The theme is the `dark` class on `<html>`
  (shadcn's `.dark` variables) and a `theme` cookie (path `/`, one year).
  Choosing applies at once. No flash: the Elysia routes that serve the page
  render `class="dark"` into `index.html` from the cookie; under the Vite dev
  server a two-line script in `<head>` does the same before first paint.
  Light by default. `@elysiajs/static` now serves assets only
  (`indexHTML: false`), so every page address goes through the rendering
  route.
- **Focus (change 05's rule) after actions that remove their own control.**
  - Move to, when the task leaves the view: the next task's Done, like a
    delete. When it stays in view, back to its Task actions button.
  - Move selected to and Clear: the first task in the view, else the new
    todo field.
  - Closing a tab: the next tab, else the previous one, else the new todo
    field (or the view's first button).
  - The menus' own focus return is suppressed in these cases, and the tests
    check focus again after the page settles.
- **Contrast.** Done tasks' badges are grey (neutral 600 on 50) instead of
  faded with opacity, which failed 4.5:1. The axe scan now includes done
  tasks of every priority. Badges have dark-mode colours too.
- **Motion.** Colour transitions on hover (rows, chips, sidebar, tabs,
  badges), the Select box fading in, and rows fading in when they appear, all
  150 ms or less. Under `prefers-reduced-motion: reduce` every transition and
  animation is cut to nothing.

## What the frameworks provide, and what is hand-rolled

| Capability | Provided by | Hand-rolled |
|---|---|---|
| Look and components | shadcn/ui (copied Radix-based components), Tailwind CSS, lucide icons | the shell layout, row and badge composition, theme values |
| Menus, sub-menus, radio items, keyboard in menus | Radix via shadcn DropdownMenu | — |
| Phone sidebar (dialog, focus trap, Escape) | Radix via shadcn Sheet | — |
| Checkbox role and keyboard | Radix via shadcn Checkbox | — |
| Drag and drop | the browser's HTML drag-and-drop API | drop targets and highlight |
| Views and addresses | the History API | `useView` (≈30 lines); the four server paths for `index.html` |
| Stars, bulk move | Elysia routes and `t` schemas, Drizzle (`onConflictDoNothing`, one transaction) | — |
| API types in the browser | Eden Treaty, as before | — |
| Account menu, theme radio items | Radix via shadcn DropdownMenu | initials, the cookie |
| Dark colours | shadcn's `.dark` theme variables, Tailwind `dark:` variant | badge dark colours |
| No flash of the wrong theme | Elysia route reading the `theme` cookie | the `index.html` rewrite; the dev-server head script |
| Reduced motion | the `prefers-reduced-motion` media query | one CSS rule |

## Earlier tests changed because the spec changed

Only where change 06 replaces the old controls; each is listed in
`docs/progress.md` with the requirement that changed it:

- Row controls: the Priority and Project selects and the Rename and Delete
  buttons moved into the actions menu (*Task actions in one place*), and the
  priority is now a badge (*Priority at a glance*).
- Project views: "Show projects" / "All projects" / "No project" became the
  sidebar's All tasks / My tasks / project entries (*View by project*,
  modified); creating a project moved to the Projects page (*Projects page*).
- Focus after a rename returns to Task actions (the Rename button it
  returned to is now a menu item).

## Trade-offs

- **The whole list is loaded once, as before**, and every view, count and
  filter is derived from it in the browser. Fine at the sizes this app has;
  paging would change this.
- **Drag writes one PATCH per drop**, the same request the menu makes, so a
  drop and a menu move behave identically, including failures.
- **Stars are a separate table**, not a column on projects: a star belongs to
  a person, and projects stay shared.

## Built beyond the spec

- Addresses for each view (reload keeps the view, Back works). Polish.
- Moves say where the task went in the status line ("Moved “Buy milk” to
  Home"). Polish.
- The view after sign-in is All tasks (unspecified; logged).
- The phone sidebar closes after choosing a view. Polish.
- Rows fade in when they appear; hover colour transitions. Polish (allowed
  by ENGINEERING.md's motion rule).
