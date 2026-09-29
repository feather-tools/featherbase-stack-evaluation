# Design

Record the design decisions for this change before building: how the shared
component library is set up, how the shell and views map to routes, how stars
are stored, how drag-and-drop stays keyboard-accessible, what the framework
provides and what was hand-rolled.

## Component library

- shadcn/ui, set up with its own CLI (`npx shadcn init -t vite -b radix -p
  nova`, then `npx shadcn add …`): `components.json`, generated components
  in `src/components/ui/` (button, checkbox, dropdown-menu, input, sidebar,
  sheet, tooltip, …), `@/` import alias, theme tokens in `src/index.css`.
- That CLI targets Tailwind CSS v4 and React 19, so the UI moved from
  Tailwind 3 (PostCSS) to Tailwind 4 (`@tailwindcss/vite`) and from React 18
  to React 19. React 19 was not optional: the generated components take
  `ref` as a prop, which React 18 drops, so menus opened from a shadcn
  `Button` had no anchor and rendered off screen.
- The app's own tokens (priority badge colours, the urgent bar, the star,
  the focus outline, success) sit beside shadcn's in `src/index.css`, with
  light and dark values.
- Icons: lucide-react (shadcn's default).
- Motion: shadcn's menu/sheet animations, rows fading in, the selection bar
  and "Saved." check fading in, colour transitions on hover. All of it is
  cut to ~0 under `prefers-reduced-motion: reduce` (one global rule).

## Shell and routes

- `Workspace` (was `TodoList`) owns the data and renders shadcn's
  `SidebarProvider` → `AppSidebar` + `SidebarInset` (top bar, then the body:
  starred tabs, the status line, the view).
- Views live in the URL hash: `#/my-tasks` (default), `#/all-tasks`,
  `#/projects`, `#/projects/<id>`. The hash, not the path, because the path
  space belongs to the API (`GET /projects` is the API) and Encore's static
  file server has no single-page fallback. A reload keeps the view; Back
  works. No router library: four views, one small hook (`src/route.ts`).
- A view change resets the filter to All, clears the selection and closes a
  rename. A project id that no longer exists sends you to Projects, and so
  does deleting the project you're viewing; both *replace* the history entry
  (`history.replaceState`), so Back skips the gone project instead of
  bouncing back to Projects (verifier finding F3).
- Sidebar: app name, My tasks, All tasks, Projects, then every project with
  a star button (24 × 24 px, WCAG 2.2 target size) and its open count. My tasks / All tasks show open counts;
  Projects shows how many projects there are.
- Top bar: the phone's "Open menu" button (hidden from 768 px up) and the
  account button. The account menu shows the email, a Light / Dark radio
  pair and Sign out.
- Phone (< 768 px): shadcn's sidebar becomes an off-canvas sheet opened by
  "Open menu"; choosing a view closes it. Tabs stay in the body and wrap.

## Stars

- Table `stars (user_id, project_id, starred_at)`, primary key (user_id,
  project_id), both foreign keys `ON DELETE CASCADE` (migration 5). Nothing
  existing changes.
- `GET /stars`, `PUT /stars/:projectId`, `DELETE /stars/:projectId`, each
  answering my starred project ids oldest first. Starring twice or
  unstarring what isn't starred changes nothing. An id that can't name a
  project, or names none, is `404` for `PUT` (a `DELETE` of a valid id that
  isn't starred is a no-op `200`).
- Tabs are my stars in that order. Closing a tab unstars it.
- The UI stars optimistically and rolls back with an error if the save fails.

## Tasks in the new layout

- My tasks = todos with no project (the list is still shared, so that
  includes other people's; see spec gap 21). Its subtitle says so: "Tasks in
  no project, from everyone who shares this list". All tasks = every todo, each
  labelled with its project or "My tasks" (the label hides below 640 px).
- Adding in My tasks or All tasks gives no project; in a project, that
  project.
- A row: select box, round done check, title (+ created/changed by),
  where-label (All tasks only), priority badge, "Task actions" menu.
- Select box: takes no space and is `visibility: hidden` until the row is
  hovered or has focus (`group-hover` / `group-focus-within`), or any task is
  selected. Keyboard: tabbing onto a row's done check shows its select box,
  and Shift+Tab reaches it. On touch screens (`pointer: coarse`) it always
  shows, since there is no hover (spec gap 25).
- Priority badge: a button named "Priority: High|Normal|Low", with a flag,
  a dash or a down arrow and the word. Choosing it cycles Low → Normal →
  High → Low and saves. An open high-priority row gets a red inset bar and a
  medium-weight title; a done row is struck through and its badge dimmed.
- Task actions (a shadcn dropdown): Rename, Priority (sub-menu of three
  radio items), "Move to" (My tasks and every project except the current
  one), Delete. Double-clicking the title still renames.
- Moving: one `PATCH` with only `projectId` (so title, priority and done
  don't change), with the todo's version and an idempotency key, like every
  other change. Several: one `PATCH` per selected todo in list order; the
  first failure stops, shows its error next to that todo and leaves the rest
  selected.

## Drag and drop, and its keyboard route

- HTML5 drag and drop: a row is `draggable` and carries its id under a
  private type (`application/x-todo-id`); My tasks and each sidebar project
  accept that type (highlighted while dragged over) and call the same move.
- Keyboard and screen-reader users move with "Task actions" → Move to, or
  "Select" + "Move selected to". Dragging is only the mouse shortcut.

## Keyboard and focus (additions to change 05's table)

| After | Focus |
| --- | --- |
| Saving or cancelling a rename | that todo's "Task actions" (was its Rename button) |
| Deleting | the next todo's "Task actions", else the previous one's, else "New todo title" |
| Moving a todo out of the view (menu) | the next todo's "Task actions", else "New todo title" |
| Moving selected | "New todo title" |
| Choosing the priority badge | stays on the badge |
| Clear selection | "New todo title" |
| New project | "New project title"; Escape or Cancel returns to "New project" |
| Deleting a project | "New project" on the Projects page |
| Closing a starred tab | the next tab's close button, else the previous one's, else "New todo title" (on the Projects page, "New project") |
| A failed or refused "Move to" | that todo's "Task actions" |
| A failed or refused "Move selected to" | "Move selected to" (the rest stay selected) |
| Signing in | "New todo title", or "New project" when the address is the Projects page |

A menu choice that moves focus itself tells the menu not to hand focus back
to its button when it closes.

## Theme

- Light by default. The choice is a `theme` cookie (one year,
  `SameSite=Lax`), so it is per browser and survives sign-out.
- A few lines of inline script in `index.html` read the cookie and set the
  `dark` class on `<html>` before anything is drawn, so a dark page never
  flashes light. `src/theme.ts` switches it afterwards.

## What the framework provides, and what was hand-rolled

- Encore: the three star endpoints (`api()`), request validation, auth, the
  migration, the generated client and the published contract (regenerated,
  checked by `npm run check`).
- Hand-rolled: the hash route hook, drag and drop (native HTML5; shadcn has
  none), initials from an email, the theme cookie and its pre-paint script.

## Tests

- `e2e/app-layout.spec.ts`: one test per scenario of this change, named
  after it, plus "Move from the actions menu", "Priority from the actions
  menu…", and "Done tasks look done…".
- `todo/stars.test.ts`: stars through Encore's runtime (pin, someone else's,
  unstar, project deleted, missing project).
- Every earlier browser test was moved to the new controls (the actions
  menu, the priority badge, sidebar links, the account menu); their
  scenarios and expected values are unchanged except where this change
  moved a control (focus after a rename now lands on "Task actions").
- Accessibility (axe, WCAG 2.2 AA tags: wcag2a, wcag2aa, wcag21a, wcag21aa,
  wcag22aa): the list, a selection, the account menu, dark, the
  Projects page, a project, a rename, a conflict, a phone and its open menu.

## Trade-offs

- A hash route is less pretty than a path, but needs no server fallback and
  can't collide with an API path.
- Moving several tasks is several requests, not one transaction; each move
  is independent and safely retried, and a partial failure says which task
  failed.
- The shared list makes "My tasks" everyone's project-less tasks until
  personal lists arrive.

## Built beyond the spec

| What | Belongs to |
| --- | --- |
| Views in the URL hash (reload keeps the view, Back works) | polish |
| Starring from the Projects page and from a project's title, not only the sidebar | polish |
| Rename project / Delete project on a project's title row (carried over from change 04) | polish |
| Priority can also be chosen directly in the actions menu (Low / Normal / High) | polish |
| Stars are shown filled / outlined with `aria-pressed` | polish |
| A failed star or unstar rolls back and says so | polish |
| The phone's sidebar closes itself after choosing a view | polish |
| Sidebar entries highlight while a task is dragged over them | polish |
| Back and Forward move between views; redirects replace their entry (tested) | polish |
| An add with no reply waits as an "Unsaved todo" card with its own Retry (verifier finding F4) | polish |
| Select boxes always show on touch screens | polish (spec gap 25) |
