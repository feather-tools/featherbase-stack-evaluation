# Spec changes to carry to `impl/adonis`

Spec edits made directly on this branch during owner feedback rounds. Each
one needs applying to `impl/adonis` (the shared spec branch), after which this
list can be emptied.

No pending edits. The last one (rename by double-clicking, change 01) was
carried upstream in `impl/adonis` commit ba274e4.

## Open questions found while building changes 02–05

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
