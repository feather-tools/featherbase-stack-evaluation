# Design

Recorded before building, 2026-09-29.

## Facilities

| Capability | Facility | Native / custom |
| --- | --- | --- |
| Who is calling | `authHandler` + `Gateway` (`encore.dev/auth`), reading the session from a typed `Cookie<"session">` auth parameter | native |
| Signed-in only | `auth: true` on every todo endpoint; Encore answers `401 unauthenticated` before the handler runs | native |
| Current user in a handler | `getAuthData()` from `~encore/auth` | native |
| Setting and clearing the session cookie | `Cookie<"session">` field in the sign-up / sign-in / sign-out response types, with `httpOnly`, `sameSite`, `maxAge` | native |
| Email and password checks | `IsEmail` and `MinLen` from `encore.dev/validate` on the request fields | native |
| Password hashing | Node's built-in `crypto.scrypt` with a random salt per password; `timingSafeEqual` to compare | custom (Encore has no password facility) |
| Sessions | Random 32-byte token in the cookie; only its SHA-256 is stored, in a `sessions` table with an expiry | custom (Encore has no session store) |
| Schema | `2_users.up.sql`: `users`, `sessions`, and nullable `created_by` / `updated_by` on `todos` | native |
| Browser | The generated client; its `requestInit: { credentials: "include" }` lets the hot-reload UI (another port, same site) send the cookie. Encore's local CORS already allows credentials from any origin in development | native |

## Decisions

- **One service, one database.** Accounts live in the `todo` service next
  to the todos (`todo/auth.ts`), in the same `todo` database. Attribution
  joins todos to users, and change 03's production start and migration
  command target one real database, so one schema and one
  `schema_migrations` table keep that simple.
- **Emails** are trimmed and lower-cased before saving and comparing, so
  "Sam@Example.com" and "sam@example.com" are one account. A unique
  constraint on `users.email` catches two sign-ups racing; the loser gets
  `409 already_exists` "That email is already taken."
- **Wrong email and wrong password** get the same answer, `401
  unauthenticated` "Wrong email or password." An unknown email still runs a
  scrypt hash so the two take about as long.
- **Sessions** last 30 days. The cookie is `HttpOnly` and `SameSite=Lax`,
  not `Secure`: the app is served over plain HTTP on localhost here, and
  curl won't send a `Secure` cookie over HTTP. Behind TLS it should be
  `Secure`; that is a deployment setting, not built here.
- **Sign-out** deletes the session row and clears the cookie. It works
  whether or not the cookie is still valid.
- **Attribution**: `created_by` and `updated_by` reference `users`. A new
  todo's creator is also its last changer (adding is a change). Every rename
  or done/not-done sets `updated_by`. The API returns the people as emails:
  `createdBy` and `updatedBy`, each `string | null`. Todos from before
  accounts keep `NULL` for both, and the UI shows neither line.
- **API use without the browser**: sign in with `POST /auth/signin`, keep
  the `session` cookie, send it back (`curl -c jar` / `-b jar`). The README
  shows this.
- **UI**: the page first asks `GET /auth/me`. `401` shows the sign-in form
  (fields "Email" and "Password", buttons "Sign in" and "Create account");
  no todo request is made. Any later `401` (session expired, signed out
  elsewhere) returns to that form. Signed in, the header shows the email and
  a "Sign out" button; each todo shows "Created by …" and "Last changed by
  …".

## Tests

- Server tests call endpoints through `~encore/clients` with an explicit
  `authData`, because direct calls skip Encore's runtime: no request
  validation, no auth check, no middleware (probe on 2026-09-29).
- "Errors don't reveal internals" gets a test that fails if the service
  middleware is removed. Only an HTTP response shows `internal_message`
  (in-process callers always see Encore's generic message), so the test is
  a browser-suite API test: it renames the `todos` table through a
  superuser connection to the e2e namespace's database (`encore db
  conn-uri --superuser`), asks for the list, checks for a `500` with no
  database text, and renames it back.
- Browser tests sign in once in global setup and share that session
  (`storageState`); sign-up / sign-in tests start with no session. A second
  person is a second browser context signed in as another user.

## Trade-offs

- Hand-rolled sessions and hashing are small, but they are security code.
  scrypt (N=16384, r=8, p=1) is Node's built-in memory-hard KDF; no extra
  dependency.
- Keeping accounts in the `todo` service is less "microservice", but data
  that is always joined belongs together, and it is one deployable either
  way.
- No rate limiting on sign-in, no password reset, no email verification:
  out of scope (proposal).

## Built beyond the spec

| What | Belongs to |
| --- | --- |
| Passwords need at least 8 characters; emails must look like emails (`400 invalid_argument`) | polish (spec gap logged) |
| Emails are case-insensitive | polish |
| A new todo's creator is also shown as its last changer | polish (spec gap logged) |
| `GET /auth/me` returns the signed-in person | polish (the UI needs it) |
| A `401` mid-session returns to the sign-in form | polish |
| Server tests for sign-up, sign-in, attribution below the UI | polish |
| Sign-out is tested ("Sign out", "Signing out ends the session"), though the spec has no scenario for it | polish (spec gap logged) |
| Choosing Create account (or Sign in) twice quickly sends one request (tested for Create account) | polish |
