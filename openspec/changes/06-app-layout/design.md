# Design

## Context

Changes 01–05 built one page (`/`) with a header, a projects bar, the add
form, filters and the list, styled by the starter kit's own CSS. This change
gives the app a project-management shell (a full-height sidebar, a top bar
over the body, starred-project tabs at the top of the body), a Projects
page, a visible priority badge, easy ways to move tasks and an account menu
with the theme switch, all built with shadcn/ui and Tailwind CSS
(ENGINEERING.md, "From the app layout"). The one data change is per-person
stars. Production hardening is deferred: development setup only.

## The component library

- **Tailwind CSS v4** through its official Vite plugin (`@tailwindcss/vite`)
  in `vite.config.ts`. `inertia/css/app.css` is the Tailwind entry with
  shadcn/ui's neutral theme tokens (light, and dark under
  `[data-theme="dark"]`). The kit's hand-written CSS (1,259 lines) and the
  kit components built on it (Page, Logo, ThemeToggle, FlashToasts,
  SharedListLayout) are removed, so there is one styling system.
- **shadcn/ui**, style `radix-nova` (Radix primitives), added with its CLI
  (`npx shadcn add …`). `components.json` sits at the project root (the CLI
  needs `package.json` beside it); the root `tsconfig.json` maps `~/*` to
  `inertia/*` so the CLI resolves the aliases. Components live in
  `inertia/components/ui/` exactly as the CLI writes them (excluded from
  lint and Prettier, so they can be updated the same way); `cn()` is in
  `inertia/lib/utils.ts`. Used: Button, Input, Label, Checkbox,
  NativeSelect, DropdownMenu, Dialog, Sheet. Icons: lucide-react.
- **Contrast.** Two tokens are darker than shadcn's defaults so that text
  passes WCAG AA (axe-core): muted text (`--muted-foreground`, grey on the
  light muted surface) and the destructive red used for text. Done rows are
  muted by colour and a strike-through, never by opacity; badges are never
  faded. axe-core scans done, high, low and selected rows, both menus, the
  tabs and the Projects page, in light and dark.
- **Motion** (ENGINEERING.md): rows fade in (160 ms), menus, dialog and sheet
  use shadcn's quick open/close animations, the status text fades in, and
  hover/focus states change colour with short transitions. All of it is
  switched off under `prefers-reduced-motion: reduce`.

## Views and routes

Each view has a URL, so reloads and links keep it; the filter stays
`?filter=all|open|done`.

| View           | Route               | Shows                                                    |
| -------------- | ------------------- | -------------------------------------------------------- |
| My tasks       | `GET /` (`home`)    | todos with no project; adding here adds with no project   |
| All tasks      | `GET /all`          | every todo, each labelled with its project or "My tasks"; adding here adds with no project |
| Projects page  | `GET /projects`     | every project with open and done counts, its star, New project |
| A project      | `GET /projects/:id` | that project's todos; adding here adds into it; its star and a "Project actions" menu (Rename project, Delete project) |

The old `?project=` page query is dropped outright (nothing deployed). An
unknown project id answers the 404 page. "Titles to fix" (change 04) stays
on every list view, under the add box. Sign-in lands on My tasks.

All pages render inside one persistent Inertia layout, `AppShell`, so moving
between views keeps the shell mounted. The shell's data comes from each page
controller through `shellProps(user)` as three lazy page props (`projects`
with their counts, `starred` ids in star order, `openCounts` for My tasks and
All tasks), reloaded with the list after every change.

## The shell

- **Sidebar** (left, full height, sticky): the app name "Todos" at its top,
  then a navigation "Sidebar" with My tasks, All tasks, Projects (the
  Projects page) and every project by title. Each entry's link is named by
  its label alone ("Home"); its open count sits beside it and is the link's
  description (`aria-describedby`, "2 open"). The Projects entry has no
  count (see spec gaps). Each project has a star button "Star <project>" /
  "Unstar <project>" (`aria-pressed`).
- **Top bar** (right of the sidebar, over the body only): the account button
  and, on phones, "Open menu".
- **Body**, from the top: the tabs ("Starred projects" navigation: a link
  per starred project in star order, current one `aria-current="page"`, and
  a close button "Unstar <project>"), the view's title with its All/Open/Done
  filters, the add box and status line, titles to fix, the selection bar,
  the list. The body fills the width beside the sidebar (no centred column).
- **Phone** (below 768 px): the sidebar is hidden and "Open menu" opens it in
  a shadcn Sheet (a modal dialog: focus trapped, Escape closes); choosing a
  view closes it. Tabs stay in the body and wrap.

## Account menu and theme

The top bar's account button is a round avatar with my initials (the first
letters of the first two parts of the email's name, split at `.`, `_`, `-`
or `+`, else its first two letters: `sam.jones@…` → "SJ", `me@…` → "ME"),
named "Account menu". Its menu (shadcn DropdownMenu) shows "Signed in as"
and my email, "Switch to dark theme" / "Switch to light theme", and Sign
out. The theme keeps change 01–05's behaviour: light unless this browser
chose dark, remembered in the `app_theme` cookie, and written by the server
into `<html data-theme>` so a page never loads in the wrong theme first;
switching changes the attribute at once. The signed-out pages have no theme
switch (they follow the cookie).

## Stars

- Table `project_stars`: `user_id` → `users` and `project_id` → `projects`
  (both `ON DELETE CASCADE`), `created_at`; primary key
  `(user_id, project_id)`, so one star per person per project. Deleting a
  project removes its stars; nothing else changes. Tabs are ordered by
  `created_at`, then project id.
- `User` has a Lucid `manyToMany` `starredProjects` through the table,
  used to star (`sync([id], false)`, so a second star keeps the first) and
  unstar (`detach`). `Project.starredBy(userId)` lists them in order with
  their counts.
- API: `PUT /api/projects/:id/star` and `DELETE /api/projects/:id/star`,
  both `204` and idempotent; `404` for no such project; `GET /api/stars`
  lists my starred projects in tab order. All in the OpenAPI contract.

## Tasks in the list

- **Row:** the selection box ("Select"), the round done check ("Done"), the
  title (double-click renames) with who added and last changed it on one
  compact muted line that truncates, in All tasks where it lives ("My tasks"
  or the project), the priority badge, and "Task actions".
- **One visible checkbox per row** (owner): the selection box is transparent
  until the row is hovered or has keyboard focus, and stays shown on every
  row while any task is selected. It stays in the accessibility tree and tab
  order, so keyboard and screen-reader users reach it as they reach the row.
- **Priority badge:** a button "Priority: <level>" with an icon and the word
  (High: flag, Normal: minus, Low: down arrow; colour only reinforces).
  Choosing it saves the next level, Low → Normal → High → Low, through the
  change queue from change 05. Open high-priority rows stand out with a red
  left bar and a tinted background (`data-stands-out`).
- **Actions menu** (shadcn DropdownMenu, a `menu` with arrow keys): Rename;
  Priority (radio items Low, Normal, High); Move to (My tasks and every
  project except where it is); Delete. The row's Priority select, Project
  select, Rename and Delete buttons are gone (spec: "Task actions in one
  place").
- **Filters:** All, Open and Done links with counts, for that view.

## Moving tasks

- **Menu:** Move to → a destination. With the keyboard: Enter or Space on
  "Task actions", arrows, Enter. This is the keyboard route for dragging.
- **Dragging:** each row is draggable (HTML5 drag and drop); My tasks and
  each project in the sidebar accept a drop and highlight while a task is
  over them. Mouse only; the menu and the selection bar are its keyboard and
  touch equivalents.
- **Several:** tick the selection boxes; the bar shows "<n> selected",
  "Move selected to" (a menu of destinations) and "Clear".
- **Server:** one task through the menu moves with `PATCH /api/todos/:id
  { projectId }`; a drop or several tasks with the new `POST /api/todos/move
  { ids, projectId }`, in one transaction: all move or none (`404` if any id
  doesn't exist), each gets its version bumped and me as last changed by.
  Only the project changes.
- The status line then says `Moved "Buy milk" to Home` or `Moved 2 tasks to
  My tasks`. A move away from its task that fails is announced once as an
  alert under the status line.

## Focus (change 05 rules, adapted)

| Action | Focus afterwards |
| ------ | ---------------- |
| Rename saved or cancelled, saved anyway after a conflict | that task's "Task actions" (was its Rename) |
| Delete, Move to, or a change that takes the task out of the view | the same control on the next task, else the previous, else "New todo title" |
| Priority badge | stays on the badge |
| Move selected to, Clear | "New todo title" |
| Closing a tab | the next tab's close button, else the previous one's, else the view's title |
| Project renamed or rename cancelled | "Project actions" |
| Project deleted | the Projects page's title |
| A menu closed without choosing | its button (Radix) |

## Framework facilities used, and hand-rolled

| Need | Facility | Kind |
| ---- | -------- | ---- |
| Look and components | shadcn/ui (Radix) + Tailwind v4 via its Vite plugin | native (library) |
| Menus, dialog, sheet: keyboard, focus trapping and return | Radix through shadcn DropdownMenu, Dialog, Sheet | native (library) |
| Stars table, relation and ordering | Lucid migration, `manyToMany` with `sync`/`detach`, query builder | native |
| Star and move API, validation, contract | AdonisJS router, VineJS, transformers, the contract | native |
| Pages and the persistent shell | Inertia pages with a shared layout; lazy props and partial reloads | native |
| Dragging onto the sidebar | HTML5 drag and drop events | hand-rolled (small): shadcn has no drag and drop; dnd-kit is heavier than three handlers |
| Selecting several | React state in the list | hand-rolled (small) |
| Priority cycling | the change 05 queue in `TodoItem` | hand-rolled (small) |
| Initials | a small function | hand-rolled (small) |

## Earlier tests changed, and why

Only where this change's spec changed the UI they drove:

- Rename and Delete are chosen from "Task actions" (changes 01, 02, 04, 05
  tests; the helper `chooseTaskAction`), and focus after them is on "Task
  actions" (change 05 keyboard tests, renamed to say so).
- Priority is read from the badge and set from the menu or badge (change 03
  tests, change 05 "No false Saved" tests).
- The projects bar became the sidebar, projects have their own URL, are
  created on the Projects page and renamed or deleted from "Project
  actions"; a task moves from its menu (change 04 tests).
- The email and Sign out are in the account menu (change 02 tests, change 05
  layout tests).
- The phone test (change 05) opens the sidebar with "Open menu".
- The axe-core test (change 05) now also scans done/high/low rows, a
  selection, both menus (the menu alone, since an open Radix menu hides the
  page from screen readers), the tabs and the Projects page, and waits for
  fades to finish before measuring contrast.
- The change 04 upgrade test lists the stars migration too.

## Risks / Trade-offs

- Replacing the kit's CSS restyles every page; the change 05 layout and
  axe-core tests re-check them.
- Dragging has no touch support on phones; the menu covers phones.
- A transparent selection box is still a tab stop per row.

## Built beyond the spec

| Behaviour | Where | Belongs to |
| --------- | ----- | ---------- |
| Each view has its own URL (`/`, `/all`, `/projects`, `/projects/:id`) | routes | polish |
| `GET /api/stars` and a bulk `POST /api/todos/move` in the API | API | polish (API parity from change 01) |
| Project JSON gains `openCount` and `doneCount` | API | 06 (the Projects page counts) |
| "Moved … to …" status message | page | polish |
| A drop target highlights while a task is over it | sidebar | polish |
| A star button on the project's own header and the Projects page | pages | polish |
| Motion: fades and quick transitions, off under reduced motion | CSS | polish (ENGINEERING.md) |
