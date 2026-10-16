# Design

## Context

Changes 01–04 left a working UI whose controls all have accessible names,
but focus is lost whenever a control disappears (saving or cancelling a
rename, deleting), there is no "Saving / Saved" feedback, errors are
paragraphs near their form rather than tied to their field, and rows don't
fit a 320-pixel screen (two selects and two buttons on one line). No server or
data changes.

## Decisions

This change is browser-only. React and the platform provide everything
needed: refs and effects for focus, ARIA attributes for names, states and
announcements, CSS for layout. No UI library is added.

### Keyboard and focus

Every control is a native `button`, `input`, `select` or checkbox, so all
actions work by keyboard in document order. Double-clicking a title also has
the Rename button. Focus after each action:

| After | Focus goes to |
|---|---|
| Adding (Enter or Add) | the "New todo title" field, empty and ready for the next |
| Saving, cancelling, retrying or resolving a rename | that todo's Rename button |
| Deleting a todo | the next todo's Done checkbox, else the previous one's, else "New todo title" |
| A rename finding the todo deleted, then Cancel | as for deleting |
| Creating a project | "New project name" |
| Saving or cancelling a project rename | Rename project |
| Deleting a project | All projects |
| Signing in / up | "New todo title" |
| Signing out | Email |

Rows carry `data-todo-id`, so the list can find "the next row" after one
disappears. A small `useFocusAfterRender` hook holds a selector and focuses
it once React has rendered. Focus is always visible: a 3-pixel
`:focus-visible` outline on every control.

### Feedback says what's happening now

- One status line under the heading (`role="status"`, polite), present
  whenever the list is shown. It says "Saving…" (or "Adding…",
  "Deleting…") while a request runs, then "Saved", "Added" or "Deleted"
  with the todo's title.
- **Anything newer replaces it.** Starting any action clears the status, the
  add error and all row errors. A failure clears the status, so no stale
  "Saved" is left.
- Errors appear next to their field and are tied to it: the field gets
  `aria-invalid="true"` and `aria-describedby` pointing at the error, which
  sits right after it with `role="alert"`. This applies to new todo title,
  rename field, project name fields, and a row's failed done / priority /
  project change (tied to that row's controls). Sign-in errors are tied to
  both email and password.
- **Announced once.** Each message lives in exactly one live region: errors
  in their `role="alert"`, outcomes in the status line. Nothing else is
  `aria-live`.

### Screen readers

- Names: the fixed names from ENGINEERING.md, plus "Priority", "Project",
  "New todo priority", "New project name", "Project name", "Retry", "Save
  mine anyway", and the navigations "Show projects" and "Filter todos". The
  main list is named "Todos".
- States: Done is a real checkbox; the chosen filter and project are
  `aria-pressed`; priority and project are native selects.
- Each row's controls are described by the todo's title
  (`aria-describedby`), so "Rename, button, Buy milk" says which todo, while
  the names stay the fixed ones the tests and ENGINEERING.md use.

### Layout from 320 to 1440 pixels and at 200% zoom

- Rows wrap: checkbox and title on the first line, then the selects and
  buttons, which wrap as needed. Titles break anywhere
  (`overflow-wrap: anywhere`) so a 200-character word can't push the page
  sideways.
- Selects, buttons and project names are capped at the available width
  (`max-width: 100%`) and wrap their text. A 200-character project name
  would otherwise make each row's Project select 1000 pixels wide.
- Forms (new todo, new project, rename, sign-in) wrap their controls.
- 200% zoom halves the CSS width: 1440 pixels at 200% is laid out like 720
  pixels, and 640 like 320. Tests check 320, 390, 720 and 1440 pixels wide.

### Tests

- Keyboard: real key presses only (`Tab`, `Enter`, `Escape`, typing), with
  focus checked after each action.
- Layout: at each width, the page has no sideways scroll, and every row's
  action is inside the viewport and works.
- Automated accessibility: `@axe-core/playwright` on the signed-out page,
  the list with projects and a title to fix, and a rename with an error.
  Official Playwright-ecosystem tooling.
- Screenshots at 390 and 1440 pixels: `bun run screenshots` writes them to
  `docs/screenshots/`. It is a separate command, not part of `bun run test`,
  so tests never rewrite committed files.

## Facilities

| Capability | Facility | Native / custom |
|---|---|---|
| Focus after actions | React refs and `useEffect`; one small hook | native (library) + ~15 lines custom |
| Announcements | ARIA live regions (`role="status"`, `role="alert"`) | native (platform) |
| Error-to-field ties | `aria-invalid`, `aria-describedby` | native (platform) |
| Layout | CSS flex-wrap, `overflow-wrap`, `:focus-visible` | native (platform) |
| Accessibility check | `@axe-core/playwright` | ecosystem |

## Trade-offs

- **Status line for every save**, including a Done click. A screen reader
  hears "Saved" often, but always about the latest action, and only once.
- **Width instead of real zoom.** Playwright can't press Ctrl-+; testing the
  halved width is the standard equivalent. Real browser zoom was checked by
  hand only as noted in the README.
- **No skip link or keyboard shortcuts.** The page is short; tab order is
  document order. Not asked for.

## Built beyond the spec

- The status line also says which todo was saved ("Saved “Buy bread”").
  Polish.
- Row controls are described by their todo's title (screen readers hear
  which todo a Rename or Delete is for). Polish that fits "find every
  control by name".
- `bun run screenshots` (task 2.1 asks for screenshots).
