# Spec changes to carry to `impl/adonis`

Spec edits made directly on this branch during owner feedback rounds. Each
one needs applying to `impl/adonis` (the shared spec branch), after which this
list can be emptied.

No pending edits. The last one (rename by double-clicking, change 01) was
carried upstream in `impl/adonis` commit ba274e4.

## Open questions found while building changes 02–06

The spec files were not edited. Each entry: the change, the question, the
reading this implementation chose, and proposed wording.

### 02 Users

1. **Accessible names for the account controls.** ENGINEERING.md lists names
   for the todo controls only.
   _Chosen:_ textboxes "Email" and "Password"; buttons "Sign up", "Sign in",
   "Sign out".
   _Proposed (ENGINEERING.md, UI):_ add "…, and for accounts: "Email",
   "Password", "Sign up", "Sign in", "Sign out"."

2. **Who "last changed" a todo nobody has changed since adding it.**
   _Chosen:_ the person who added it (adding is the first change).
   _Proposed (users spec, "Show who did what"):_ "A new todo shows its
   creator as the last to change it."

3. **Password rules.** The spec asks for "a password" with no rules.
   _Chosen:_ the starter kit's rule, 8 to 32 characters.
   _Proposed:_ "A password MUST be at least 8 characters."

4. **Is `Sam@Example.com` the same email as `sam@example.com`?**
   _Chosen:_ yes; emails are trimmed and compared without case.
   _Proposed (scenario "Email already used"):_ "…an email that already has an
   account, in any letter case…"

5. **How an HTTP client signs in.** The technical spec asks the README to
   show it, and change 01 asks for everything as a JSON API, but neither says
   whether this is a session cookie or a token.
   _Chosen:_ the browser's session cookie plus the CSRF token, through JSON
   endpoints `POST /api/signup`, `POST /api/session`, `DELETE /api/session`.
   _Proposed:_ "An HTTP client signs in through the JSON API and keeps the
   session it gets, as a browser does."

### 03 Priority and API contracts

6. **Accessible names for priority.** Not listed in ENGINEERING.md.
   _Chosen:_ each todo's select is "Priority"; the new-todo form's is "New
   todo priority" (options Low, Normal, High).
   _Proposed (ENGINEERING.md, UI):_ add ""Priority" on each todo and "New
   todo priority" when adding."

7. **Can a priority be chosen when adding?** The requirement says "a todo I
   add without choosing one is normal", implying one can be chosen.
   _Chosen:_ yes, optionally, in the API and the form.
   _Proposed:_ "…I can choose a priority when adding; without choosing, it
   is normal."

8. **Unknown request fields.** "Every request MUST be checked against the
   contract" doesn't say whether unknown fields are an error.
   _Chosen:_ ignored (VineJS drops them), and the document says so
   (`additionalProperties: true` on request bodies).
   _Proposed:_ "Fields the contract doesn't know are ignored" — or "…are
   rejected", if a misspelled field on a change should be an error.

9. **Where the document is served.** Not specified.
   _Chosen:_ `GET /api/openapi.json`, no sign-in needed.
   _Proposed:_ "…served at a documented URL without signing in."

### 04 Projects and reliable editing

10. **Accessible names for projects, retries and conflicts.** Not listed.
    _Chosen:_ navigation "Projects" with links "All todos", "No project"
    and each project (with its todo count); "New project title" and "Create
    project"; "Rename project", "Delete project", and while renaming
    "Project title", "Save", "Cancel"; each todo's "Project" select; the list
    "Titles to fix"; buttons "Retry" and "Save mine anyway".
    _Proposed (ENGINEERING.md, UI):_ add these names.

11. **What is a "character"?** "Emoji count as characters" doesn't say how a
    multi-part emoji (👨‍👩‍👧, 👍🏽, a flag) counts.
    _Chosen:_ what a person sees (grapheme clusters): each is one.
    _Proposed:_ "Characters are counted as people see them: any emoji is one
    character."

12. **Which line breaks?** _Chosen:_ `\n`, `\r`, U+2028, U+2029, U+0085,
    vertical tab and form feed. _Proposed:_ "no line breaks of any kind
    inside".

13. **Which edits are "competing edits"?** The scenarios are renames.
    _Chosen:_ renames are checked (the browser sends the version it opened
    with); one-click changes (done, priority, project) and deletes are not,
    since nothing typed can be lost. A rename whose conflict didn't touch the
    title saves without asking. In the API, `version` is optional.
    _Proposed:_ "A rename MUST NOT overwrite a title someone else saved after
    I opened it."

14. **Where does a todo added while viewing a project go?** _Chosen:_ into
    that project. _Proposed:_ "A todo I add while viewing a project goes into
    it."

15. **Which saves offer Retry?** _Chosen:_ the typed ones (adding and
    renaming todos, creating and renaming projects) show Retry; a failed
    checkbox, select or delete shows the message and is retried by choosing
    again. _Proposed:_ "…let me retry without reloading and without typing
    again."

16. **Readiness endpoint.** Not named. _Chosen:_ `GET /health/ready` (and
    `GET /health/live`). _Proposed:_ "…at a documented URL".

17. **Duplicate project names?** _Chosen:_ allowed. _Proposed:_ say whether
    two projects may share a title.

### 05 Everyday usability

18. **Is there a "Saved" message at all?** The requirement assumes one.
    _Chosen:_ one polite status line under the add form ("Saving…",
    "Saved") for every change. _Proposed:_ "The app says when a change is
    being saved and when it is saved…"

19. **Where exactly does focus go?** "A sensible, enabled control".
    _Chosen:_ see the table in change 05's design.md (e.g. after Delete, the
    same control on the next todo; after a rename, that todo's Rename).
    _Proposed:_ name the target for each action in the requirement.

20. **"200% zoom" when tested automatically.** _Chosen:_ a 720 px wide
    window (1440 px at 200%), plus 320 px; real browser zoom wasn't used.
    _Proposed:_ "…at 200% zoom (a 720-pixel-wide layout)".

21. **Where do errors about one-click controls go?** "Errors appear next to
    the field they're about" — a checkbox or Delete has no field. _Chosen:_
    inside the todo's row, tied to its controls. _Proposed:_ "…next to the
    field or item they're about".

22. **Is a page that can't load because the database is down covered by
    "never hidden"?** The scenario is about saving. _Chosen:_ yes; the
    page says the database is unavailable (`503`) with "Try again".
    _Proposed:_ "…a page loaded while the database is unavailable says so
    and lets me try again."

23. **A second change to a todo while one is saving.** Not covered.
    _Chosen:_ it waits and is saved after the first; "Saved" only when both
    are; if the first fails, neither is said to be saved. _Proposed:_ "A
    change I make while another is saving is saved after it, or I'm told it
    wasn't."

24. **Typing while an add is saving.** Not covered. _Chosen:_ kept; the
    field empties only if it still holds what was sent. _Proposed:_ "What I
    type while an add is saving is never erased."

25. **Account errors and screen readers.** "Hear errors… once" doesn't say
    it covers sign-up. _Chosen:_ it does: each field error is one alert tied
    to its field, and focus moves to it. _Proposed:_ extend the "Hear an
    error" scenario to sign-up.

### 06 App layout and look

26. **Does the Projects entry in the sidebar have a count?** The Rules say
    "Sidebar counts are open tasks"; the prototype shows the number of
    projects there. _Chosen:_ no count on Projects (each project shows its
    open count). _Proposed:_ "…Projects (no count), and each project with its
    number of open tasks".

27. **Where does a view live in the address?** Not said. _Chosen:_ `/` My
    tasks, `/all`, `/projects`, `/projects/<id>`, each with `?filter=`.
    _Proposed:_ "Each view has its own address, so reloading keeps it."

28. **What is the account button called, and what are the initials?**
    Not in ENGINEERING.md's names. _Chosen:_ "Account menu"; initials are
    the first letters of the first two parts of the email's name (split at
    `.`, `_`, `-`, `+`), else its first two letters. _Proposed:_ add "Account
    menu" and the theme items' names ("Switch to dark theme" / "Switch to
    light theme") to the shell's names.

29. **Where does focus go after closing a tab, moving several, or deleting a
    project?** "A sensible, enabled control". _Chosen:_ the next tab's close
    button (else the previous, else the view's title); "New todo title";
    the Projects page's title. _Proposed:_ name them, as for change 05.

30. **What does a selection box do for keyboard users?** "Appears only on
    hover or focus". _Chosen:_ it stays in the tab order and shows when its
    row has focus. _Proposed:_ "…appears when I hover a row or move focus
    into it".

31. **Where are Rename project and Delete project?** The prototype shows
    neither. _Chosen:_ a "Project actions"
    (⋯) menu on the project's header. _Proposed:_ add "Project actions" to
    the shell's names.

32. **Where do the signed-out pages switch theme?** The switch is in the
    account menu, which needs an account. _Chosen:_ signed-out pages follow
    the remembered theme and have no switch. _Proposed:_ say so.

33. **Does a move by dragging or of several tasks bump the version and set
    "last changed by"?** "Moving a task changes only its project." _Chosen:_
    the project changes, and like every change it counts as a change (version
    and last changed by). _Proposed:_ "…changes only its project (it counts
    as a change by me)".

