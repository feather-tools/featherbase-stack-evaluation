# Design

## Context

Change 01 left the kit's sign-up and sign-in pieces in place but switched
off (`accountsDisabled` middleware). This change turns accounts on, puts the
whole list behind sign-in, and records who created and who last changed
each todo. The list stays shared.

## Framework facilities used

| Need                                  | Facility                                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Sessions and signing in/out           | `@adonisjs/auth` session guard (`web`), as the kit configures it; `auth.use('web').login()` / `.logout()` |
| Password hashing and checking         | `withAuthFinder(hash)` mixin on `User` (scrypt, the kit's hasher); `User.verifyCredentials()`              |
| Password never serialized             | The generated `UserSchema` marks `password` `serializeAs: null`; `UserTransformer` picks only id and email |
| Only signed-in people reach the list  | The kit's `auth` middleware (redirects pages to `/login`, answers `401` to JSON)                           |
| Signed-in people skip sign-in pages   | The kit's `guest` middleware                                                                               |
| Input rules (email, password)         | VineJS; `unique()` rule for a taken email                                                                  |
| Creator and last changer              | Lucid `belongsTo` relations, preloaded with the list                                                       |
| Adding the columns                    | A Lucid migration (`created_by_id`, `last_changed_by_id`, nullable foreign keys)                           |
| Tests signed in                       | `@adonisjs/auth` Japa plugins: `loginAs()` on the API client and the browser context                       |

## Decisions

**One write path, again.** Change 01 says everything the browser does is
also a JSON API. So sign-up, sign-in and sign-out are JSON endpoints, and the
Sign up / Sign in pages call them through Tuyau (as the Todos page does)
instead of the kit's Inertia form posts:

| Operation | Request                                             | Success                              | Errors                                           |
| --------- | --------------------------------------------------- | ------------------------------------ | ------------------------------------------------ |
| Sign up   | `POST /api/signup` `{ email, password }`            | `201 { data: User }`, now signed in  | `422` email taken, invalid email, short password |
| Sign in   | `POST /api/session` `{ email, password }`           | `200 { data: User }`, now signed in  | `400` wrong email or password                    |
| Sign out  | `DELETE /api/session`                               | `204`                                | `401` not signed in                              |

`User` is `{ id, email }`. The pages `/signup` and `/login` only render the
forms (guest only). Every `/api/todos` route and the Todos page need a
signed-in session: the API answers `401`, the page redirects to `/login`.

**Email and password only.** The spec says an account has an email and a
password, so the kit's "Full name" and "Confirm password" fields are
dropped from the form and the validator. The `full_name` column stays
(nullable, unused) rather than adding a migration to remove it.

**Emails compared without case.** An email is trimmed and lower-cased before
it is stored or looked up, so `Sam@Example.com` and `sam@example.com` are one
account (scenario "Email already used"). Two sign-ups racing for one email:
the `unique()` rule catches the common case; the table's unique index
catches the race, and the controller answers it with the same `422` "That
email is already taken" instead of a server error.

**Wrong password.** `verifyCredentials` throws the framework's
`E_INVALID_CREDENTIALS` (`400`) for an unknown email and for a wrong
password alike (and hashes anyway, so timing doesn't tell them apart). The
message is "The email or password is wrong", as the spec asks.

**Attribution.** Two nullable columns on `todos`, `created_by_id` and
`last_changed_by_id`, both referencing `users(id)`. Adding a todo sets both
to the person adding it (adding is the first change, as `updated_at` starts
equal to `created_at`); renaming or marking done sets `last_changed_by_id`.
Deleting leaves no trace. Existing todos keep both `null`: the migration adds
columns only, and nothing is back-filled.

The API adds `createdBy` and `lastChangedBy` to each todo, each
`{ id, email } | null`. The page shows, under the title, "Added by
‹email›" and "Last changed by ‹email›", each only when known. A todo from
before accounts shows neither line.

**People are named by email**, since that is all an account has.

**Signing out** is a "Sign out" button in the header, next to the signed-in
email. It calls `DELETE /api/session`, then goes to `/login`.

**Dashboard removed.** The kit's `/dashboard` route and page are not part of
this product. After signing up or in, you land on the list (`/`).

**Sessions for HTTP clients** work as in change 01: fetch any page to get the
session and `XSRF-TOKEN` cookies, then sign in with `POST /api/session` and
keep sending the cookies. The README shows it with curl.

**Typed client regeneration.** Tuyau's registry (`.adonisjs/client`) is
committed, so a fresh checkout type-checks, and it is regenerated from the
routes by the dev server. After changing routes, run `npm run dev` once;
until then the browser code type-checks against the old routes.

## Hand-rolled, and why

- **Upgrade test database.** "Todos from before accounts" is proven on a real
  upgrade: a test creates its own throwaway database (`todo_adonis_t_*`),
  migrates it with Lucid's `Migrator`, rolls back this change's migration,
  writes todos the way change 01 did, migrates forward and checks them.
  Lucid can migrate and roll back a named connection but can't create a
  database, so a small helper does that part (as in change 01).

## Risks / Trade-offs

- **The real database** (`db.env`) could not be prepared in this session: it
  holds an empty `todos` table and a migration record left by an abandoned
  earlier run, which this code's migrations can't create over. See
  `docs/progress.md`. The upgrade tests stand in for step 8 of the checklist
  until the owner resolves it.
- **Email as the visible name** exposes everyone's email to everyone on the
  shared list. Acceptable for one shared team list; a display name can come
  later.

## Built beyond the spec

| Behaviour                                                                    | Where                                  | Belongs to |
| ---------------------------------------------------------------------------- | -------------------------------------- | ---------- |
| Emails are trimmed and compared without case                                 | `app/validators/user.ts`               | polish     |
| Passwords must be 8 to 32 characters (the kit's rule)                         | `app/validators/user.ts`               | polish     |
| An invalid email address is rejected (`422`)                                 | `app/validators/user.ts`               | polish     |
| Signed-in people opening `/login` or `/signup` go to the list                | the kit's `guest` middleware           | polish     |
| The header shows the signed-in email                                         | `SharedListLayout`                     | polish     |
| Sign-up racing for one email answers `422`, not `500`                        | `NewAccountController`                 | 04 (reliable editing) |
| Sign-in and sign-up errors tied to their field (`aria-describedby`)          | auth pages                             | 05         |
| Signing in with something that isn't an email answers `422` (so a NUL character never reaches PostgreSQL as a `500`) | `loginValidator`; test "signing in with a NUL character in the email is a client error" | polish |
| An email with no account gets the same "wrong" answer as a wrong password | `verifyCredentials`; test "Wrong password: an email with no account gets the same answer" | polish |
| Adding, changing and deleting todos without signing in answer `401` (the scenario covers listing) | auth middleware; test "Not signed in: adding, changing and deleting todos are refused" | polish |
| Sign up and Sign in pages link to each other | auth pages | polish |
| The kit's dashboard, marketing home, app and settings layouts removed | `inertia/` | polish |
