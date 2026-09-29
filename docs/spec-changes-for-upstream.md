# Spec changes to carry to `impl/adonis`

Spec edits made directly on this branch during owner feedback rounds. Each
one needs applying to `impl/adonis` (the shared spec branch), after which this
list can be emptied.

## 2026-09-29 — Change 01: rename by double-clicking the title

Status: sent to the parent session ("Manage three independent implementations…") on 2026-09-29; waiting for it to land on `impl/adonis`.

File: `openspec/changes/01-basic-todos/specs/basic-todos/spec.md`,
requirement "Rename a todo".

- Requirement text: "The app MUST let me change a todo's title." became
  "The app MUST let me change a todo's title, either with its Rename button
  or by double-clicking its title."
- Scenario "Rename" became "Rename with the button": **WHEN** I choose Rename
  on "Buy milk", change it to "Buy bread" and save, **THEN** the list shows
  "Buy bread" instead.
- New scenario "Rename by double-clicking": **WHEN** I double-click the title
  "Buy milk", change it to "Buy bread" and save, **THEN** the list shows
  "Buy bread" instead.

Why double-click, not single click: it is the TodoMVC convention (the
proposal says "much like TodoMVC") and leaves single clicks and drag-selecting
the title free for copying.
