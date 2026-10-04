# Design

## Context

Changes 01–04 built the list, accounts, priority, projects and safe
editing, with accessible names on every control. This change makes the page
comfortable: everything by keyboard with focus always somewhere useful,
feedback that only describes what is happening now, layouts from 320 to
1440 pixels and 200% zoom, and errors and outcomes that screen readers hear
once. No data changes.

## Framework facilities used

| Need                        | Facility                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| Page updates without losing place | Inertia partial reloads (`router.reload({ only })`) keep the same React elements, so focus survives when the element stays |
| Keyboard and focus tests    | `@japa/browser-client` (Playwright) with real key presses (`keyboard.press('Tab')`, `Enter`, `Escape`, `Space`) |
| Layout tests                | Playwright viewport sizes (320, 390, 720 = 1440 at 200%, 1440) and screenshots                       |
| Automated accessibility check | `@axe-core/playwright` (the axe-core engine) on every page and state, in the browser suite          |

## Decisions

### Keyboard and focus

- Every control is a native `input`, `select`, `button` or link, so it is
  reachable with Tab and works with Enter/Space; the tab order is the
  reading order (header, titles to fix, projects, the project's actions,
  add form, filters, list; within a row: Done, Priority, Project, Rename,
  Delete).
- Focus is always visible: one `:focus-visible` outline for every
  focusable element, in both themes, on top of the kit's own styles.
- Controls in a row are no longer disabled while their change saves (a
  disabled element drops focus to the page). A second change to the same
  todo while one is saving waits and is saved right after it (later values
  for the same field win; a delete wins over a change); "Saved" shows only
  when all have been saved. If the first fails, the waiting one isn't sent
  and the row's error says it wasn't saved, never "Saved". A second Delete
  finds the todo gone and counts as done, so each action happens once.
- Typing in "New todo title" while an add saves is kept: when the reply
  arrives the field empties only if it still holds exactly what was sent;
  text typed on after it stays on its own, text that replaced it stays as
  typed. Text changed while saving is a new todo (a new idempotency key).
- Where focus goes after each action:

  | Action                                    | Focus afterwards                                                        |
  | ----------------------------------------- | ----------------------------------------------------------------------- |
  | Add (Enter or Add), including a retried add | the "New todo title" field, empty, ready for the next                |
  | Rename saved, cancelled (Escape or Cancel), or saved anyway after a conflict | that todo's Rename button; if someone deleted the todo meanwhile, the list reloads first and focus goes to the next todo's Rename, else the previous one's, else "New todo title" |
  | Sign up or sign in refused for a field (email taken or invalid, password too short or long) | that field (the first, if both)             |
  | Delete, or a change that takes the todo out of the view (marked done in Open, moved to another project) | the same control on the next todo, else the previous one, else "New todo title" |
  | Done, Priority, Project that leave the todo in view | stays on that control                                        |
  | A rename or add that fails, conflicts or finds the todo deleted | the title field, with the message tied to it       |
  | Project created                           | "New project title", empty                                             |
  | Project renamed or rename cancelled       | "Rename project"                                                       |
  | Project deleted                           | "All todos"                                                            |

  Focus is placed after the list has reloaded, by looking the control up
  (`data-todo-id` and `data-action` on the row's controls).

### Feedback says what's happening now

- One status line (`role="status"`, polite) under the add form says
  "Saving…" while a change is on its way and "Saved" when it is done. Any
  newer change replaces it; a failure clears it, so a "Saved" is never left
  next to an error.
- Errors appear next to what they are about: under the add or rename
  field, under the project form, or inside the todo's row for its Done,
  Priority, Project and Delete (the row's controls point to it with
  `aria-describedby`). The page-level error line from change 01 is gone.
- Messages clear when you change what they are about (typing, choosing
  again).

### Works on any screen

- Rows wrap: the checkbox and title stay on the first line, and Priority,
  Project, Rename and Delete wrap onto the next line as needed; long titles
  and emails wrap anywhere, so nothing is pushed off screen. The add form,
  projects bar, filters and header wrap the same way. No fixed widths wider
  than 320px.
- Checked at 320, 390, 720 (1440 at 200% zoom: the browser lays out 720 CSS
  pixels) and 1440 pixels wide: no sideways scrolling, and every action is
  inside the viewport and works. Screenshots at 390 and 1440 are in
  `docs/screenshots/`.

### Screen readers

- Names: as listed in ENGINEERING.md and the earlier designs. States: the
  Done checkbox is checked or not; the current filter and project have
  `aria-current="page"`; the selects show their value; a field with an
  error is `aria-invalid` and described by the error.
- Errors are announced once: each is one `role="alert"` element, inserted
  when the error happens and not re-rendered while it stays. This includes
  the sign-up and sign-in field errors (email taken, invalid email,
  password length), each tied to its field; each submit clears the old
  errors so a repeated one is announced again. Outcomes
  ("Saving…", "Saved") come from the one polite status line.
- Automated check: axe-core over the sign-in, sign-up and list pages in
  their main states (empty, with todos and projects, rename open, an error
  shown, titles to fix) must find no violations. What was not checked by
  hand is listed in the README (screen readers, real zoom, real phones).

## Hand-rolled, and why

- **Focus placement.** Inertia and React don't move focus after a list
  reload; a small helper (`inertia/lib/focus.ts`) focuses the first
  control that exists from a list of candidates.
- **The status line.** A few lines of React context; no toast library, so
  the feedback sits in the page where screen readers find it.

## Risks / Trade-offs

- **Controls stay enabled while saving.** A second change waits for the
  first and is then saved; the idempotency key (change 04) makes a doubled
  add safe anyway.
- **Cancelling a rename while its save is still in flight** closes the
  editor at once; if that save then finds the todo deleted, the stale row
  stays until the next reload (focus is still on an existing control).
- **Automated checks don't prove real use.** axe-core finds missing names,
  contrast and ARIA mistakes, not whether the page is pleasant with a
  screen reader; see the README.

## Built beyond the spec

| Behaviour | Where | Belongs to |
| --------- | ----- | ---------- |
| `lang="en"` on the page (axe-core requires it)                                        | `inertia_layout.edge`       | polish |
| Focus rules for the project controls (created, renamed, deleted)                      | `projects.tsx`              | polish |
| "Saving…" / "Saved" also for project changes                                          | `projects.tsx`              | polish |
| Text typed after a sent title is kept on its own (the sent title is removed from the front) | `NewTodoForm`       | polish |
| Focus moves to the field of a refused sign-up or sign-in                              | `AccountForm`               | polish |
| Layout checked at 320, 720 and 1440 px as well as the scenario's 390 px, and in dark theme by axe-core | `usability.spec.ts` | polish |
