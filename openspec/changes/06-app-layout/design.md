# Design

## Context

Changes 01–05 built one page (`/`) with a header, a projects bar, the add
form, filters and the list, styled by the starter kit's own CSS. This change
gives the app a project-management shell (top bar with starred-project tabs,
a sidebar with My tasks, All tasks and Projects), a Projects page, a visible
priority badge, and easy ways to move tasks, all built with shadcn/ui and
Tailwind CSS (ENGINEERING.md, "From the app layout"). The one data change is
per-person stars. Production hardening is deferred: development setup only.

## The component library

- **Tailwind CSS v4** through its official Vite plugin (`@tailwindcss/vite`),
  added to `vite.config.ts`. `inertia/css/app.css` becomes the Tailwind entry
  with shadcn/ui's theme tokens (light and `.dark`); the kit's hand-written
  CSS (1,259 lines) is removed, so there is one styling system.
- **shadcn/ui**, set up with its CLI (`npx shadcn init`, `npx shadcn add …`),
  `components.json` pointing at the Inertia folder: components are copied
  into `inertia/components/ui/`, the `cn()` helper into `inertia/lib/utils.ts`,
  aliases `~/components`, `~/lib`. Used: Button, Input, Label, Checkbox,
  Badge, DropdownMenu, Sheet (phone sidebar), Dialog (New project),
  Separator, Tooltip-free. Icons: lucide-react (shadcn's default, already in
  the kit).
- The theme toggle stays: it now sets the `dark` class shadcn's tokens use
  (the page's `data-theme` cookie is kept, read into the class server-side).

## Views and routes

Each view has a URL, so reloads and links keep it; the filter stays
`?filter=all|open|done`.

| View           | Route               | Shows                                                    |
| -------------- | ------------------- | -------------------------------------------------------- |
| My tasks       | `GET /` (`home`)    | todos with no project; adding here adds with no project   |
| All tasks      | `GET /all`          | every todo, each labelled with its project or "My tasks"; adding here adds with no project |
| Projects page  | `GET /projects`     | every project with open and done counts, star, New project |
| A project      | `GET /projects/:id` | that project's todos; adding here adds into it; star, Rename project, Delete project |

The old `?project=` page query is dropped outright (nothing deployed). An
unknown project id answers the 404 page. "Titles to fix" (change 04) stays
at the top of every list view. Sign-in lands on My tasks.

All four pages render inside one persistent Inertia layout, `AppShell`
(top bar and sidebar), so moving between views keeps the shell mounted. The
shell's data (projects with counts, my stars, the My tasks / All tasks open
counts) comes from each page controller through one helper,
`shellProps(user)`, and is refreshed with the list after every change.

## The shell

- **Top bar:** "Todos" (links to My tasks), a navigation "Starred projects"
  with one tab per starred project in the order starred (a link named by the
  project, current one `aria-current="page"`, and a close button "Unstar
  <project>"), then the signed-in email, the theme toggle and Sign out.
- **Sidebar** (navigation "Sidebar"): My tasks, All tasks, then Projects
  (link to the Projects page) and every project by title. Each entry's link
  is named by its label alone ("Home"); its open count is shown beside it
  and tied with `aria-describedby` ("2 open"). Each project has a star
  button "Star <project>" / "Unstar <project>" (`aria-pressed`). The
  Projects entry shows no count (see spec gaps: the prototype counts
  projects, the rules say sidebar counts are open tasks).
- **Phone** (below 768 px): the sidebar is hidden and a button "Open menu"
  opens it in a shadcn Sheet (a modal dialog with focus trapped, Escape
  closes); choosing a view closes it. Tabs stay in the top bar and wrap.

## Stars

- Table `project_stars`: `user_id` → `users` and `project_id` → `projects`
  (both `ON DELETE CASCADE`), `created_at`; primary key
  `(user_id, project_id)`, so one star per person per project. Deleting a
  project removes its stars; nothing else changes. Tabs are ordered by
  `created_at`, then project id.
- Lucid model `ProjectStar`; `User` gets a `manyToMany` `starredProjects`
  through the table (pivot timestamps), used for listing in order.
- API: `PUT /api/projects/:id/star` and `DELETE /api/projects/:id/star`,
  both `204` and idempotent (starring twice keeps one star; unstarring an
  unstarred project is fine); `404` for no such project. `GET /api/stars`
  lists my starred projects in tab order. All in the OpenAPI contract.

## Tasks in the list

- **Row:** Select checkbox ("Select"), Done checkbox ("Done"), the title
  (double-click renames), in All tasks the project label ("My tasks" or the
  project), the priority badge, and the actions button ("Task actions").
- **Priority badge:** a button named "Priority: <level>" showing an icon and
  the word (High: flag, Normal: minus, Low: arrow down; colour only
  reinforces). Choosing it saves the next level, Low → Normal → High → Low,
  through the change queue from change 05, so quick clicks are all saved in
  order. Open high-priority rows stand out with a red left bar and a
  tinted background; done rows are struck through and muted.
- **Actions menu** (shadcn DropdownMenu, a real `menu` with arrow-key
  navigation): Rename; Priority (radio items Low, Normal, High); Move to (My
  tasks and every project except where it is now); Delete. The row's
  separate Priority select, Project select, Rename and Delete buttons are
  gone (spec: "Task actions in one place").
- **Filters:** All, Open and Done links with counts above every list, for
  that view.
- **Add:** "New todo title", "New todo priority", Add, as before; the view
  decides the project.

## Moving tasks

- **Menu:** Move to → a destination (keyboard: open with Enter/Space,
  arrows, Enter). This is the keyboard route for everything dragging does.
- **Dragging:** each row is draggable (HTML5 drag and drop); My tasks and
  each project in the sidebar accept a drop and highlight while a task is
  over them. Dropping sends the same change as the menu. Dragging is mouse
  only; the menu and the selection bar are its keyboard equivalents.
- **Several:** Select checkboxes; while any are selected a bar shows "<n>
  selected", "Move selected to" (a menu of destinations) and "Clear".
- **Server:** one task moves with `PATCH /api/todos/:id { projectId }`
  (unchanged); several with a new `POST /api/todos/move { ids, projectId }`
  in one transaction: all move or none (`404` if any id doesn't exist), each
  gets its version bumped and me as last changed by. Only the project
  changes.
- After a move the status line says `Moved "Buy milk" to Home` or
  `Moved 2 tasks to My tasks`, replacing "Saved".

## Focus (change 05 rules, adapted)

Radix returns focus to a menu's trigger when it closes. After rename saved
or cancelled, focus goes to that todo's "Task actions" (it was the Rename
button); after delete or a move that takes the task out of the view, to the
same control on the next todo, else the previous, else "New todo title".
After moving several, "New todo title".

## Framework facilities used, and hand-rolled

| Need | Facility | Kind |
| ---- | -------- | ---- |
| Look and components | shadcn/ui (Radix primitives) + Tailwind v4 via its Vite plugin | native (library) |
| Menus, dialog, sheet with keyboard and focus handling | Radix through shadcn DropdownMenu, Dialog, Sheet | native (library) |
| Stars table | Lucid migration, model and `manyToMany` | native |
| Star/move API | AdonisJS router, VineJS validators, transformers, the contract | native |
| Pages and the persistent shell | Inertia pages with a shared layout; partial reloads | native |
| Dragging onto the sidebar | HTML5 drag and drop events | hand-rolled (small): shadcn has no drag and drop; a library (dnd-kit) is heavier than the three handlers needed |
| Selecting several | React state in the list | hand-rolled |
| Priority cycling | the change 05 queue in `TodoItem` | hand-rolled (small) |

## Risks / Trade-offs

- Replacing the kit's CSS restyles every page (sign-in, sign-up, errors);
  change 05's layout and axe-core tests re-check them.
- Dragging has no touch support on phones; the menu covers phones.
- Moving several is one request, so a failure moves none and says so.

## Built beyond the spec

| Behaviour | Where | Belongs to |
| --------- | ----- | ---------- |
| Each view has its own URL (`/`, `/all`, `/projects`, `/projects/:id`) | routes | polish |
| `GET /api/stars` and a bulk `POST /api/todos/move` in the API | API | polish (the browser uses them; API parity from change 01) |
| Project JSON gains `openCount` and `doneCount` | API | 06 (the Projects page counts) |
| "Moved … to …" status message | page | polish |
| A drop target highlights while a task is over it | sidebar | polish |
| Theme toggle kept, now switching shadcn's dark tokens | top bar | polish |
