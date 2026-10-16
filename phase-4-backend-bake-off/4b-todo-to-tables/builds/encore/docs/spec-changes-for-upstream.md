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

## 03-task-priority-and-contracts

### 9. Choosing a priority when adding

- **Where:** Requirement "Set a priority" ("A todo I add without choosing
  one is normal").
- **Question:** can I choose a priority while adding, or only change it
  afterwards?
- **Chosen:** both. The add form has a "New todo priority" list starting at
  Normal; the API's `priority` on `POST /todos` is optional.
- **Proposed wording:** "…each todo's priority, also when I add it…"
- **Status:** logged only.

### 10. "Every request is checked against the contract": unknown fields

- **Where:** technical, "The contract is enforced both ways".
- **Question:** is a request with a field the contract doesn't list a bad
  request?
- **Chosen:** no. Types, required fields, allowed values and formats are
  checked (Encore's request validation); fields the contract doesn't list
  are ignored, and the document says so. Responses, by contrast, are strict:
  an unlisted field is a contract break (so a leaked field can't reach a
  client).
- **Proposed wording:** "…a bad one (a missing or wrongly typed field, or a
  value that isn't allowed) is rejected…"
- **Status:** logged only.

### 11. "The app is upgraded" means: migrate, then start

- **Where:** "Upgrade my list" and "Upgrades keep existing data".
- **Chosen:** upgrading is `npm run migrate` followed by the new version's
  `npm start`; the start never migrates.
- **Status:** logged only; consistent with the spec.

## 04-projects-and-reliable-editing

### 12. What counts as a "character" in a title

- **Where:** "Titles follow clear rules", "Emoji count as characters".
- **Question:** code points or what a person sees (grapheme clusters)?
- **Chosen:** Unicode code points, as Postgres's `char_length` counts. A
  simple emoji (🍎) is one; an emoji built from several code points (a
  family, a skin tone) counts as several.
- **Proposed wording:** "…200 characters (Unicode code points)…"
- **Status:** logged only.

### 13. Which changes count as "competing edits"

- **Where:** "Competing edits are caught".
- **Question:** only renames, or any change to a todo someone changed
  since I opened it?
- **Chosen:** any change (title, done, priority, project) carries the
  version I saw and is refused if the todo changed since. A rename shows
  their title and "Save mine anyway"; a done/priority/project change takes
  the current todo and says it wasn't saved. Deleting is not version-checked.
- **Proposed wording:** add "…including marking it done, its priority and
  its project; deleting is not checked."
- **Status:** logged only.

### 14. Deleting a busy project: which kind of error

- **Where:** "Keep projects that still have todos".
- **Chosen:** `400 failed_precondition` (Encore's code for "the data
  doesn't allow it"), message "This project still has todos. Move or delete
  them first."
- **Status:** logged only.

### 15. Project titles, and where a new todo goes

- **Where:** "Manage projects", "View by project".
- **Questions:** must project titles be unique? Where does a todo added
  while viewing a project go?
- **Chosen:** titles need not be unique; a todo added while a project is
  chosen goes into that project (otherwise it would vanish from view).
- **Status:** logged only.

### 16. The readiness check's address and answer

- **Where:** technical, "Readiness reflects the database".
- **Chosen:** `GET /ready`, no sign-in: `200 { "ready": true,
  "schemaVersion": 4 }`, or `503 unavailable` with the reason (database
  unreachable, or schema at another version).
- **Status:** logged only.

### 17. The first second of an outage

- **Where:** "An unavailable database is never hidden".
- **Gap:** the spec doesn't say how quickly a refusal must come.
- **Done here:** the app trusts a database check for one second; a request
  in that second can wait up to Encore's 30-second connection timeout
  before being refused with the same `503`. After that, refusals take about
  2 seconds or less.
- **Status:** logged only.

## 05-keyboard-and-ui-polish

### 18. Where "Saved" and "Saving" appear

- **Where:** "Feedback says what's happening now".
- **Question:** errors go next to their field; where do "Saving" and
  "Saved" go?
- **Chosen:** one status line under the header (and a polite live region),
  shared by every save; an error replaces it and appears next to its field.
- **Proposed wording:** "…a single "Saving"/"Saved" message that any newer
  action replaces; errors appear next to the field they're about."
- **Status:** logged only.

### 19. 200% zoom and "any screen" can only be emulated here

- **Where:** "Works on any screen".
- **Chosen:** checked at viewport widths 320, 390, 640 (a 1280 px window
  at 200%), 768 and 1440 px in Chromium. Real zoom, real devices and other
  browsers are not checked; the README says so.
- **Proposed:** say which widths and which browsers count as "any screen".
- **Status:** logged only.

### 20. "Announced once" is measured, not heard

- **Where:** "Screen readers can follow", "Hear an error".
- **Chosen:** the test counts `role="alert"` insertions carrying the
  message (exactly one) and checks the field's `aria-describedby` and
  `aria-invalid`. No screen reader was run.
- **Status:** logged only.

## 06-app-layout

### 21. "My tasks" in a shared list

- **Where:** "My tasks and All tasks"; proposal "Rules at a glance".
- **Question:** the requirement says "my personal tasks — those without a
  project", but everyone still shares one list (personal lists come later).
  Are other people's project-less tasks "mine"?
- **Chosen:** the rule at a glance, literally: My tasks = every task with no
  project, whoever made it; All tasks labels them "My tasks". Its subtitle
  says what it holds: "Tasks in no project, from everyone who shares this
  list" (it said "Personal tasks", which misled).
- **Proposed wording:** "My tasks shows the tasks that are in no project
  (until personal lists, everyone's)."
- **Status:** logged only.

### 22. Views and addresses

- **Where:** "The app shell"; design.md asks "how the shell and views map to
  routes".
- **Chosen:** views live in the URL hash (`#/my-tasks`, `#/all-tasks`,
  `#/projects`, `#/projects/<id>`), so a reload keeps the view. The default
  view is My tasks. Listed under "Built beyond the spec".
- **Status:** logged only.

### 23. Name of the account button

- **Where:** ENGINEERING.md's list of shell names.
- **Question:** the list names every shell control except the account
  button.
- **Chosen:** "Account" (its visible text is the initials); the menu's
  entries are "Light", "Dark" (radio items) and "Sign out".
- **Status:** logged only.

### 24. "Stands out" and "look done" are shown, not measured

- **Where:** "Priority at a glance".
- **Chosen:** an open high-priority row gets a red inset bar and a heavier
  title; tests check the bar is drawn (`box-shadow`) and that a done row's
  title is struck through. Whether it "stands out" enough is a judgement
  for the screenshots.
- **Status:** logged only.

### 25. Selecting on a touch screen

- **Where:** "A calm task row" and "Works on a phone".
- **Question:** the select box appears on hover or focus; touch screens
  have no hover, and focusing a row there means tapping a control that does
  something else. Yet every action must be reachable on a phone.
- **Chosen:** where the main pointer is coarse (a touch screen,
  `pointer: coarse`), the select boxes always show. With a mouse or
  keyboard they follow the spec. The browser tests run with a mouse, so this
  is only seen on real touch devices (not checked here).
- **Proposed wording:** "…appear only when I hover or focus a row (always on
  touch screens)…"
- **Status:** logged only.

### 26. README's product table

- **Where:** README "Product evolution".
- **Found:** it still listed the old change 6 (declarative framework).
- **Done:** the rows are now copied from the canonical
  `featherbase-stack-evaluation/spec/README.md`. Its links to changes 08–10
  point to folders this repository doesn't have yet.
- **Status:** fixed here.

### 27. A lost add, then corrected, or followed by another add

- **Where:** 04 "No duplicates from lost replies" and "Failed saves can be
  retried"; 05 "Everything by keyboard".
- **Question:** after an add's reply is lost, I fix a typo, or type a
  different todo, and press Enter. Is that the lost add or a new one?
- **Chosen (owner, via the verifier):** make it visible. The lost add waits
  as an "Unsaved todo" card with its own editable title and priority and
  Retry; retrying it is that add, corrected if I changed it (one todo). The
  add box always adds a new todo.
- **Status:** logged only.
