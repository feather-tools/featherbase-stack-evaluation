# Design

## Context

Change 01 is a shared list with no sign-in. This change adds accounts, requires
a session for every todo operation (browser and API), and records who created
and last changed each todo. The real database already holds todos; they keep
their data and get no creator.

## Decisions

### Authentication: Elysia's own pieces, not a mounted auth library

Elysia has no authentication or session store of its own. Its docs recommend
Better Auth, mounted with `.mount(auth.handler)`. I didn't use it:

- Mounted handlers bypass Elysia's route schemas, so Eden Treaty can't type
  them and Elysia can't check their requests and responses. Change 03 requires
  every request and response to be checked against one published contract,
  and the browser to take its types from it.
- Its sign-up requires a `name` the spec doesn't ask for, it brings four
  tables (user, session, account, verification), and its errors aren't the
  app's `{error}` shape.

What Elysia and Bun do provide is used directly:

| Capability | Facility | Native / custom |
|---|---|---|
| Password hashing | `Bun.password.hash` / `verify` (argon2id, Bun's built-in) | native (runtime) |
| Session cookie | Elysia's reactive `cookie` with a `t.Cookie` schema; `httpOnly`, `sameSite: 'lax'`, `path: '/'`, 30-day `maxAge` | native |
| "Must be signed in" guard | an Elysia `macro` (`auth: true`) whose `resolve` loads the user and returns 401 otherwise; routes get a typed `user` | native |
| Request validation | `t` schemas for email (`format: 'email'`) and password | native |
| Session store | `sessions` table: SHA-256 of a random 32-byte token, user id, expiry | custom (Elysia has none) |
| Email-taken detection | the unique index on `users.email`; PostgreSQL's unique-violation (23505) becomes 409 | custom mapping |

The cookie holds a random token; the database holds only its hash, so a leaked
database can't be replayed as sessions. Signing the cookie (Elysia's
`secrets`) would add a secret to configure without adding safety: an unknown
token simply matches no session.

Sign-in with an unknown email still runs a password verification against a
fixed hash, so response time doesn't reveal which emails have accounts. The
error is the same "Email or password is wrong" either way.

### API

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| POST | `/api/auth/sign-up` | `{email, password}` | 201 `{user}`, sets cookie | 409 email taken, 422 |
| POST | `/api/auth/sign-in` | `{email, password}` | 200 `{user}`, sets cookie | 401, 422 |
| POST | `/api/auth/sign-out` | — | 204, clears cookie | — |
| GET | `/api/auth/me` | — | 200 `{user}` | 401 |

`user` is `{id, email}`. Every `/api/todos` route requires the session cookie
and answers 401 `{error: "Sign in first"}` without it. A todo gains
`createdBy` and `updatedBy`, each `{id, email}` or `null`.

Emails are trimmed and lower-cased before storing and comparing, so
`Sam@Example.com` and `sam@example.com` are one account.

### Storage (migration `0001`)

- `users(id, email unique, password_hash, created_at)`
- `sessions(id, token_hash unique, user_id → users on delete cascade, expires_at, created_at)`
- `todos.created_by_id`, `todos.updated_by_id` → `users`, nullable, `on delete
  set null`. Existing rows get `NULL` in both: no creator, as the proposal
  says. No existing column is touched.

Adding a todo sets both columns to the current user; every change sets
`updated_by_id`. Responses read the todo back with two joins on `users`.

### Browser

`App` asks `/api/auth/me` first. Signed out, it shows a sign-in form (Email,
Password, Sign in) with a switch to a sign-up form (Sign up); todos are never
requested. Signed in, it shows the list with "Signed in as …" and Sign out.
If any todo request answers 401 (session expired or signed out elsewhere) the
app returns to the sign-in form. Each row shows "Created by …" and "Last
changed by …" when known.

### Tests

- API tests (`bun test`, Eden `treaty(app)`) sign up through the API and pass
  the returned cookie on each call.
- Browser tests sign up a fresh account per test through `page.request`
  (which shares the page's cookies), then use the UI.
- Browser tests now pick free ports (ENGINEERING: no fixed ports); change 01's
  tests used 8113/8114.

## Trade-offs

- **Custom session table** instead of Better Auth: ~80 lines of our own code
  in exchange for one contract, one error shape and typed browser calls.
- **Sessions don't slide.** A session lasts 30 days from sign-in; then you
  sign in again. Expired rows no longer match and are ignored, but nothing
  deletes them (sign-out deletes its own row). Known gap: a periodic cleanup.
- **No `Secure` cookie flag.** The app is served over plain HTTP on localhost;
  a deployment behind HTTPS should add it (known gap).
- **No rate limiting on sign-in.** Not asked for; noted as a gap.

## Built beyond the spec

- A password must be 8 to 1000 characters (logged in
  docs/spec-changes-for-upstream.md). Polish.
- Email must look like an email (`format: 'email'`) and is matched
  case-insensitively. Polish.
- `GET /api/auth/me`, so the browser knows whether it is signed in. Needed by
  the UI; no scenario.
- Sessions expire after 30 days. Polish.
- Sign in and Sign up can't be submitted twice while one is in progress
  (CHECKLIST: one action, one effect). Polish.
- An expired session in the middle of use returns you to the sign-in form.
  Polish.
- Todos show "Last changed by" also when the creator made the last change.
- Browser tests use free ports instead of 8113/8114 (ENGINEERING fix to change
  01).
