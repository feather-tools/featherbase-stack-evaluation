# Spec changes to carry upstream

Edits agreed with the owner in this implementation, to be carried to the shared
spec. Each entry: where, what changed, and why.

## Change 01 — basic todos (agreed 2026-09-29)

The coordinator's update (Enter/Escape, *Cancel a rename*, *Show an empty list
clearly*) arrived via `impl/elysia` and is already upstream; the entries below
are on top of it.

1. **`specs/basic-todos/spec.md` — Rename a todo.** Added: "Save is unavailable
   while the title is blank." *Why:* the spec said a blank rename isn't saved
   but only said how for Add; this makes rename consistent with Add.
2. **`specs/basic-todos/spec.md` — Add a todo.** "spaces at either end are
   removed" → "whitespace at either end is removed". *Why:* tabs and line breaks
   are just as invisible, and change 04 trims all Unicode White_Space; this
   avoids a behaviour change later.
3. **`proposal.md` — What Changes.** Added: "Not included: TodoMVC's 'clear
   completed', 'toggle all' and filters kept in the URL. The list opens on
   All." *Why:* "much like TodoMVC" left it unclear whether these were in scope.
4. **`specs/basic-todos/spec.md` — Add a todo.** Added: "The list is shared:
   changes made elsewhere appear when I reload." *Why:* says plainly that other
   people's changes are not pushed live.
5. **`specs/basic-todos/spec.md` — Add a todo.** Added "Titles are shown
   exactly as typed, never interpreted as markup" and *Scenario: Titles show
   exactly as typed* ("<b>milk</b>"). *Why:* ENGINEERING.md requires rendering
   user text literally; without a scenario it could not be tested under the
   "tests trace to the spec" rule.
   **Withdrawn 2026-09-29** (owner's decision): the shared spec dropped its
   "text shown as text" requirement, so this scenario was removed to match.
   Nothing to carry upstream.
6. **`specs/basic-todos/spec.md` — Show an empty list clearly.** Added
   *Scenario: No todos yet*. *Why:* the requirement covers the whole list too,
   but its only scenario covered the Done filter.
