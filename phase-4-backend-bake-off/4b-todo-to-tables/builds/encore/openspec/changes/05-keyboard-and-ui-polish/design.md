# Design

Recorded before building, 2026-09-29. A browser-only change: no server,
contract or data changes.

## Facilities

| Capability | Facility | Native / custom |
| --- | --- | --- |
| UI | React state and effects; Tailwind classes (from the starter) | native (ecosystem) |
| Focus after actions | A "focus next" request (a CSS selector) applied after React renders | custom (small) |
| Current-only feedback | One feedback slot for the whole list: "Saving…", "Saved." or one error | custom |
| Announcements | A persistent polite live region for "Saving…"/"Saved."; errors as `role="alert"` next to their field, tied with `aria-describedby` and `aria-invalid` | native ARIA |
| Focus visible | A global `:focus-visible` outline in `src/index.css` | native CSS |
| Automated accessibility check | `@axe-core/playwright` (Deque's axe-core for Playwright) on every screen | official ecosystem |
| Layout checks | Playwright viewports 320, 390, 640 (a 1280-wide window at 200%), 768 and 1440 CSS px | official ecosystem |

## Keyboard and focus

- Tab order is the page order: header, projects, the add form, "Titles to
  fix", filters, the list (per todo: Done, Priority, Project, Rename,
  Delete). No positive `tabindex`.
- After each action focus lands on an enabled control:

  | After | Focus |
  | --- | --- |
  | Adding (Enter or Add) | "New todo title" |
  | Saving or cancelling a rename (Enter, Save, Escape, Cancel), "Save mine anyway" | that todo's Rename |
  | A failed rename | its "Todo title" field |
  | Deleting | the next todo's Delete, else the previous one's, else "New todo title" |
  | Marking done / not done so it leaves the view | the next todo's Done, else the previous one's, else the filter in use |
  | Retry | where the retried action would put it |
  | Creating a project | "New project title" |
  | Renaming a project | "Rename project"; deleting one: "All projects" |
  | A refused or failed Create project / Save project / Delete project | "New project title" / "Project title" / "Delete project" |
  | A refused Sign in or Create account | the button pressed |
  | Signing in or creating an account | "New todo title" |
  | An add that got no reply (change 06 follow-up) | its "Unsaved todo title"; after its Retry succeeds, "New todo title" |
  | Cancelling a rename of a todo someone deleted | the next todo's Delete, else the previous one's, else "New todo title" |

- Controls are no longer disabled while their own save is on its way:
  Chrome drops focus from a control that becomes disabled. That includes
  Create project, Save project, Sign in and Create account: while busy
  they are `aria-disabled` (dimmed, wait cursor) and a ref ignores a second
  press; they are still `disabled` while their field is blank. A second change
  to a busy todo is ignored instead (so one action is still one save).
- Every button, field and select shows a visible outline when focused
  from the keyboard.

## Feedback says what's happening now

- One feedback slot for the list. Starting any save shows "Saving…";
  success replaces it with "Saved."; failure replaces it with the error,
  shown next to the field or todo it is about. Anything newer replaces
  whatever was there, so a "Saved." never sits next to a later failure.
- "Saving…"/"Saved." appear in a status line under the header and are
  spoken through a persistent polite live region (live regions added on
  the fly are often not announced).
- Errors are `role="alert"` elements next to their field, inserted once
  per failure (so announced once), with the field's `aria-describedby`
  pointing at them and `aria-invalid="true"` while they stand.
- The rename's conflict and "no longer exists" states stay as they were
  (they are the editor's state), and clear the feedback slot.

## Works on any screen

- Each todo is its Done checkbox beside its title, with its other controls
  on a line below the title at every width (first tried beside the title:
  on desktop that squeezed long titles into a narrow column). Long
  unbroken titles wrap anywhere (`overflow-wrap: anywhere`). Forms, filters
  and project buttons wrap.
- Checked at 320, 390, 640, 768 and 1440 CSS px: no horizontal scroll, and
  every control of every todo is inside the viewport. 200% zoom is emulated
  as a 640 px viewport (a 1280-px window at 200%); real browser zoom and
  real phones are not checked (README says so).

## Screen readers

- Names stay as ENGINEERING.md lists them. Each todo's controls get
  `aria-describedby` pointing at its title, so "Done, checkbox, not
  checked" is followed by which todo.
- States: Done is a real checkbox; filters and project choices use
  `aria-pressed`; selects show their value.
- Contrast: done titles move from gray-400 (2.8:1) to gray-500 (4.8:1).
  axe also caught the primary button's hover colour (indigo-500, 4.47:1)
  under the mouse right after a click; hover now darkens to indigo-700.
- axe runs on the sign-in form, the list with projects and todos, a rename
  in progress, an error, a conflict and "Titles to fix", with no violations
  allowed. No screen reader was used by hand (README says so).

## Tests

- "Work without a mouse": only `keyboard.press`/`type`, no clicks; after
  each action the focused element is checked (name, enabled).
- "A success, then a problem": a rename saves ("Saved." shown), the next
  one is too long: only the error, inside that todo's editor, tied to its
  field; no "Saved.".
- "A phone with long titles": 390 × 844, 200-character titles with and
  without spaces; no horizontal scroll, every control in view, and Rename,
  Done, Delete work.
- "Hear an error": a `MutationObserver` counts `role="alert"` insertions
  carrying the message: exactly one, and the field's `aria-describedby`
  names it.
- Layout at each width, and axe on each screen; screenshots at 390 and
  1440 px are written to `test-results/` and copies committed in
  `docs/screenshots/`.

## Trade-offs

- One feedback slot means a slow save's "Saved." can replace an error the
  person hasn't read yet; that is the spec's "current only".
- Ignoring input to a busy todo is invisible for the fraction of a second a
  save takes; disabling would be clearer but loses keyboard focus.

## Built beyond the spec

| What | Belongs to |
| --- | --- |
| Focus rules for toggling out of a view and for project actions | polish |
| Todo controls described by their todo's title | polish |
| axe runs on every screen, not only the list | polish |
| "Saving…" shown while a save is on its way (tested) | polish (the spec names it) |
| Focus after refused project and sign-in actions (verifier finding) | polish |
