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

## 02-users

### 5. Password and email rules aren't stated

- **Where:** Requirement "Sign up".
- **Question:** what counts as a valid email and password?
- **Chosen:** an email must look like one (Encore's `IsEmail`); a password
  needs at least 8 characters. Emails are trimmed and compared without case.
  Anything else is `400 invalid_argument` and the form says "Enter an email
  address and a password of at least 8 characters."
- **Proposed wording:** add to "Sign up": "An email must be a valid address,
  compared without regard to case; a password must be at least 8
  characters."
- **Status:** logged only; no spec text changed.

### 6. "Last changed by" for a todo nobody has changed since adding it

- **Where:** Requirement "Show who did what".
- **Question:** does a newly added todo have a last changer?
- **Chosen:** yes, its creator: adding is a change. A new todo shows both
  "Created by me" and "Last changed by me".
- **Proposed wording:** "…who created it and who last changed it (its
  creator, until someone changes it)."
- **Status:** logged only.

### 7. Sign-out has no scenario

- **Where:** Requirement "Sign in and out".
- **Gap:** only signing in has scenarios.
- **Done here:** tested as "Sign out": after signing out I see the sign-in
  form, also after a reload, and the old session no longer works.
- **Proposed:** "Scenario: Sign out — WHEN I sign out THEN I am asked to
  sign in again, and my old session no longer works."
- **Status:** logged only.

### 8. How long a sign-in lasts

- **Where:** proposal and "Sign in and out".
- **Question:** when does a session end on its own?
- **Chosen:** 30 days after signing in; then the app asks to sign in again.
- **Status:** logged only.
