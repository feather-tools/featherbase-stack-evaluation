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
