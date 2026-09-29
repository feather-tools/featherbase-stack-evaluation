# Spec changes for upstream

Edits agreed with the owner while building this implementation, to carry to
the shared spec.

## 01-basic-todos

### 1. "Blank title" scenario: a new todo has no old title

- **File:** `openspec/changes/01-basic-todos/specs/basic-todos/spec.md`,
  Requirement "Add a todo", Scenario "Blank title".
- **Was:** `THEN nothing is saved and the todo keeps its old title`
- **Now:** `THEN nothing is saved, and a todo being renamed keeps its old title`
- **Why:** the scenario covers both adding and renaming; only a rename has an
  old title to keep.
- **Status:** applied here.

### 2. Known gap: acting on a todo someone else already deleted

- **Where:** Requirements "Rename a todo", "Delete a todo", "Mark a todo done".
- **Gap:** the spec doesn't say what happens when I rename, complete or delete
  a todo that was deleted elsewhere since my last reload.
- **Agreed:** no spec edit in change 01. The API answers `not_found`; the UI
  shows its general "couldn't save" message. Change 04 ("Reject stale Todo
  changes": "Acting on a deleted Todo MUST explain absence…") specifies it
  fully.
- **Status:** logged only; no spec text changed.

### 3. Known gaps: rules stated in a requirement with no scenario

- **Where:** Requirements "Add a todo", "Show an empty list clearly", and the
  technical requirement "Errors don't reveal internals".
- **Gaps:**
  - "The list is shared: changes made elsewhere appear when I reload" has no
    scenario.
  - "…in the whole list or in the current filter" has a scenario for Done
    ("Nothing done yet") but none for Open.
  - "A title the database can't store" covers adding only; the requirement
    applies equally to renaming.
  - "One add, one todo" covers adding only; saving a rename twice quickly
    isn't specified.
- **Done here:** each is tested anyway ("The list is shared…", "Nothing open:
  every todo is done, choose Open", the rename half of "A title the database
  can't store", and "Saving a rename twice quickly saves once" under "Built
  beyond the spec").
- **Suggested:** add a scenario for each, or say in the spec that they need
  none.
- **Status:** logged only; no spec text changed.

### 4. Known gap: requests that can't name a todo

- **Where:** change 01 has no rule for ids that can't exist (`0`, `-1`, `1.5`,
  `99999999999999999999`), malformed JSON or unknown routes; the checklist
  expects a 4xx.
- **Done here:** `404 not_found` for impossible ids, `400 invalid_argument`
  for non-numeric ids and malformed JSON, `404` for unknown routes. Listed in
  design.md under "Built beyond the spec" against change 03.
- **Status:** logged only; no spec text changed.
