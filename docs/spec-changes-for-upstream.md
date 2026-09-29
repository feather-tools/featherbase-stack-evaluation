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

## Changes 02–05 — questions decided without the owner

Each entry: the change, the question, the choice built, and a proposed wording.
None of these edits were made to the spec files.

### Change 02 — users

1. **Password rules.** The spec says "an email and a password" with no rules.
   *Built:* 8 to 1000 characters; the email must look like an email and is
   matched case-insensitively. *Proposed wording* (Sign up): "A password has
   at least 8 characters. Emails are matched without regard to case."
2. **How a person is shown.** "Shows who created it" doesn't say by what;
   accounts have only an email. *Built:* the email ("Created by
   sam@example.com"). *Proposed wording* (Show who did what): "People are
   shown by their email."
3. **Is adding a change?** For a todo nobody has touched since it was added,
   is there a "last changed by"? *Built:* yes, the creator. *Proposed
   wording:* "Adding a todo counts as its first change."
4. **Signing out has no scenario.** *Built and tested* as "signing out ends
   the session: the list and API refuse until I sign in again". *Proposed
   scenario:* "WHEN I sign out THEN I see the sign-in form, and reloading
   doesn't show the list."
5. **How long a sign-in lasts.** Not specified. *Built:* 30 days, then sign in
   again. *Proposed wording:* "I stay signed in on this browser for 30 days
   unless I sign out."

### Change 03 — priority and API contracts

1. **Where the document lives.** Not specified. *Built:* `/api/openapi/json`
   (and a browsable `/api/openapi`). *Proposed wording* (A published API
   contract): "…served at a documented address under `/api`, named in the
   README."
2. **"A bug makes the server produce a todo without a title"** can't be
   caused from outside a correct server. *Built:* the test makes the title
   column nullable in its own throwaway database and blanks a title, so the
   real query returns a todo without one. *Proposed wording:* add "(tests may
   inject the fault)" to the scenario.
3. **Choosing a priority when adding.** The requirement says "a todo I add
   without choosing one is normal", implying you can choose one when adding,
   but no sentence says so. *Built:* a "New todo priority" select next to the
   title field, starting at Normal. *Proposed wording:* "I can choose a
   priority when I add a todo; if I don't, it is normal."
4. **Does priority change the order?** Not said beyond "keeps its place in
   the list". *Built:* no; the list stays newest first. *Proposed wording:*
   "Priority never reorders the list."
5. **Two migration runs at once.** "Running it again changes nothing"
   doesn't cover simultaneous runs (two deploys). *Built:* a lock makes the
   second wait; tested. *Proposed wording:* "…even if two runs start at the
   same time."

### Change 04 — projects and reliable editing

1. **What counts as a character.** "1 to 200 characters" and "emoji count as
   characters" don't say how an emoji built from several code points counts
   (👨‍👩‍👧 is five). *Built:* user-perceived characters (grapheme clusters), so
   every emoji is one. *Proposed wording:* "…characters as people see them:
   each emoji counts as one."
2. **Which line breaks.** *Built:* LF, CR, VT, FF, NEL, U+2028, U+2029 inside
   a title are refused; any Unicode whitespace at the ends is trimmed.
   *Proposed wording:* "no line breaks of any kind inside".
3. **How existing bad titles are "listed".** *Built:* a "Titles to fix"
   section above the list, each with its reason, and the reason on the row;
   the API carries `titleProblem` on every todo. Changing only done, priority
   or project doesn't re-check the title. *Proposed wording:* "…listed with
   the reason, and stay usable until renamed."
4. **Which edits count as competing.** The scenario is two renames. *Built:*
   a rename is refused if the todo changed in any way since the rename
   started; done / priority / project clicks are last-write-wins (a quick
   double click must not conflict with itself). *Proposed wording:* "When
   someone else changed a todo after I started renaming it…"
5. **Project names: unique? competing renames?** Not specified. *Built:*
   names may repeat; project renames are last-write-wins. *Proposed wording:*
   "Two projects may have the same name." / add a scenario if competing
   project renames matter.
6. **Where a new todo goes while a project is chosen.** *Built:* into that
   project. *Proposed wording:* "A todo I add while viewing a project goes
   into it."
7. **Readiness address and access.** *Built:* `GET /api/health/ready`, no
   sign-in, 200 `{ready: true}` or 503 `{ready: false, reason}`. *Proposed
   wording:* name the address in the README requirement.
8. **Deleting a todo someone just changed.** Not covered. *Built:* delete
   isn't version-checked. *Proposed wording:* "Deleting always deletes; only
   saves are checked for competing edits."

### Change 05 — everyday usability

1. **"Saved" and "Saving" messages.** The requirement speaks of them as if
   they existed; no earlier change asked for them. *Built:* one status line
   that says "Saving…" / "Adding…" / "Deleting…" and then "Saved “…”",
   "Added “…”" or "Deleted “…”". *Proposed wording:* "The app says when a
   change is being saved and when it has been saved; …".
2. **Errors that aren't about a field.** A failed Done, priority or project
   change, or a failed delete, has no text field. *Built:* the message
   appears in the todo's row and is tied to that row's controls. *Proposed
   wording:* "…errors appear next to the field or control they're about."
3. **Where focus goes after a delete.** "A sensible, enabled control".
   *Built:* the next todo's Done checkbox, else the previous one's, else the
   new todo field. *Proposed wording:* state it.
4. **200% zoom.** *Built and tested* as the equivalent halved width (1440 px
   at 200% lays out like 720 px); real browser zoom not tested. *Proposed
   wording:* "…at 200% zoom (equivalently, half the width)".
5. **"Announced once".** *Interpreted* as: each message is in exactly one
   live region, so it is read once when it appears. Real screen readers
   weren't used. *Proposed wording:* "…each error or outcome is announced
   once when it appears."

## Verifier findings on changes 03–04 (2026-09-29) — questions decided without the owner

1. **Change 01 — typing while an add saves.** *Add a todo* doesn't say what
   happens to the field if I start typing the next todo before the first
   add's reply arrives. *Built:* what I typed since is kept (the reply clears
   the field only if it still holds what was sent). *Proposed wording:* "After
   an add, the field is cleared unless I've already started typing the next
   todo."
2. **Change 04 — opening the app during an outage.** *An unavailable
   database is never hidden* has one scenario, where the database stops
   *while I use the app*. Opening or reloading the app during the outage
   showed the sign-in form, as if I had been signed out. *Built:* the page
   says the database is unavailable, with Try again. *Proposed scenario:*
   "WHEN I open the app while the database is unavailable THEN I'm told so,
   not asked to sign in, and it loads once the database is back."
3. **Change 03/04 — what an id is.** No requirement says ids are whole
   numbers; `2.6` was silently rounded into another project. *Built:* ids are
   whole numbers from 1 to 9007199254740991 and versions from 1; anything
   else is 422 and changes nothing. In a path, Elysia reads numeric text the
   way JavaScript's `Number()` does, so `/api/todos/1e3` names todo 1000 and
   `0x10` names 16 (a whole number either way, never a 500). *Proposed
   wording* (The contract is enforced both ways): "Ids are whole numbers; an
   id that can't exist is a bad request, not a server error."
4. **Change 03 — "valid" OpenAPI 3.1.** The requirement names OpenAPI 3.1
   but not how validity is judged. *Built:* the served document passes the
   official 3.1 `schema-base` schema (Hyperjump) and a `$ref`-resolving
   parser (`@readme/openapi-parser`), checked in the tests. *Proposed
   wording:* "…an OpenAPI 3.1 document that a standard 3.1 validator
   accepts."

## Change 06 — app layout (questions decided without the owner, 2026-09-29)

1. **The view after sign-in.** Not specified (the prototype opens on My
   tasks). *Built:* All tasks, the shared list of changes 01–05, so nothing
   anyone had disappears from the first screen. *Proposed wording:* "After
   signing in I see All tasks."
2. **Does moving count as a change?** "Moving a task changes only its
   project." *Built:* title, priority and done state never change; like any
   other edit, a move raises the version and updates "Last changed by".
   *Proposed wording:* "…changes only its project (and who last changed it)."
3. **The keyboard route for dragging.** The spec asks for dragging onto the
   sidebar; dragging can't be done by keyboard. *Built:* the task's actions
   menu, Move to, and Select + Move selected to, both by Tab, Enter and arrow
   keys. *Proposed wording:* "…by dragging it (or, by keyboard, from its
   actions menu) onto a project or My tasks."
4. **Priority in the actions menu.** The prototype's menu item cycles the
   priority like the badge. *Built:* a sub-menu to choose Low, Normal or High
   directly; the badge cycles. *Proposed wording:* "The actions menu lets me
   choose a priority."
5. **Where projects are renamed and deleted.** Not said for the new layout.
   *Built:* Rename project and Delete project on the project's own view.
6. **Empty lists.** The prototype says "No tasks here"; change 01 requires
   "No todos yet" / "No open todos" / "No done todos". *Built:* change 01's
   words, in every view.
7. **Counts and accessible names.** ENGINEERING asks for each project named
   by its name; the spec asks for its open count beside it. *Built:* the
   count is the entry's accessible description ("2 open"), so the name stays
   the project's.
8. **Tabs on a phone.** "Tabs must stay reachable." *Built:* they stay in the
   top bar and scroll sideways within it; the page itself never does.
9. **Stars made at the same moment.** "In the order I starred them" can tie.
   *Built:* ties go by project; the API gives each starred project its `tab`
   position.

### Change 06 — feedback round (2026-09-29)

10. **The account button's name.** Not in ENGINEERING's list of names.
    *Built:* "Account" (the initials are visual only; the email is its
    tooltip and in the menu). *Proposed:* add "Account" to the shell's names.
11. **The theme control.** "A light/dark switch." *Built:* two radio items,
    Light and Dark, in the account menu (a screen reader hears which is
    chosen). *Proposed wording:* "…a Light / Dark choice…".
12. **Initials.** "From the email." *Built:* the first letters of the first two
    lettered words before the @ ("real-owner" → RO), else its first two
    letters ("sam" → SA).
13. **Who created and changed a task on phones.** The verifier asked for one
    compact line, hidden or shortened on phones. *Built:* hidden below 640 px
    (the project label stays). Change 02's "Show who did what" is then
    desktop-only. *Proposed wording* (Show who did what): "…on wider screens;
    on a phone the row shows only where it lives."
14. **Where focus goes when a control removes itself.** Change 05 says "a
    sensible, enabled control". *Built:* after a move out of the view, the
    next task (else the add box); after closing a tab, the next tab (else the
    add box).

## Change 07 — tables (questions decided without the owner, 2026-09-29)

1. **Conflicts: record or cell?** "A save never overwrites someone else's
   change." *Built:* record-level versions, as the spec's version rule
   implies: my cell save is refused if anything in the record changed, even
   another column; the conflict view offers Keep mine / Keep theirs for my
   cell. *Proposed wording:* say which, since cell-level merging is what
   spreadsheet users expect.
2. **Dry run before a table exists.** A new table from a file needs a dry
   run before anything is created. *Built:* the browser parses every row
   with the shared registry and shows the report; the server checks again
   when the rows arrive. *Proposed wording:* "…before anything is created,
   I see which rows would fail and why."
3. **Renaming a table or moving it to another module.** Not asked for.
   *Not built* in v1; a table's name and module are fixed after creation.
4. **Import size.** Not specified. *Built:* at most 50,000 rows per import,
   in one transaction. *Proposed wording:* state a limit.
5. **Date order.** 03/04/2026 is ambiguous. *Built:* DD/MM first (the
   users are in India); MM/DD only when the first part can't be a month
   (12/25/2020). Excel's own date cells are read exactly. *Proposed
   wording:* "Dates are read day first."
6. **Rows added in the grid with required columns.** A new row can't be
   saved until its required cells are filled. *Built:* the row stays a
   draft, its empty required cells marked "Required", until they are
   filled; then it saves by itself.
7. **Time zone for Date & time.** Not specified. *Built (revised after
   verification):* stored as instants and shown, typed and exported on the
   viewer's own clock; imports and filters use the browser's zone; the
   server's own text (history) is UTC and says so. *Proposed wording:* "A
   date and time is shown in my time zone."
8. **Values that don't fit, in the API.** The spec keeps them flagged in the
   UI. *Built:* the API accepts them only when sent under `flagged`; a bad
   value under `values` is 422, so an API client can't flag by accident.
9. **What "fits" a number.** The spec says values are never silently
   changed but not what that means for numbers. *Built (after
   verification):* text that a number would read differently doesn't fit:
   a leading `+`, digits in space-separated groups, leading zeros (so
   `+91 98000 40000` is a Phone, and `00042` stays Text). *Proposed wording:*
   "A value fits a number type only if the number reads the same."
10. **Number precision.** Not specified. *Built:* at most 15 significant
    digits (what Excel keeps); more is refused and kept flagged, never
    rounded, whether typed, pasted, imported, or sent to the API as text or
    as a JSON number. *Decided (D77):* a Currency value with more decimals
    than the currency has (12.345 in rupees) is kept flagged, not rounded;
    likewise a time of day in a Date, and more than millisecond precision in
    a Date & time. *Proposed wording:* "A value a column can't hold exactly
    is kept as typed and flagged." 
11. **Closing a form with unsaved changes.** Not specified. *Built:* it
    asks: Keep editing or Discard changes.
