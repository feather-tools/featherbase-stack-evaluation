# Delivery contract — Encore.ts

These conventions sit alongside the product requirements in your repository
(README.md, ENGINEERING.md, and the change under `openspec/changes/`). They
fix only addresses, names and commands so your application can be checked
automatically. They add no product behaviour; where they seem to conflict
with the requirements, say so.

## Your environment

| | |
|---|---|
| Stack | Backend: Encore.ts on Node.js v24.12.0 (npm 11.6.2); the Encore CLI v1.58.6 is installed and Docker is running. Frontend: React + Vite. |
| Framework version | encore.dev 1.58.6 with Encore CLI v1.58.6 |
| Frontend | React 19.3.0, react-dom 19.3.0, Vite 8.3.1, @vitejs/plugin-react 6.1.1, TypeScript 7.0.2 |
| API + production web port | 8102 |
| Dev web port (Vite) | 5202 |
| Database | `dev` may use the database Encore manages locally. `migrate` and `start` use PostgreSQL 17.9 at localhost:5432 — login and database `todo_encore` (see `db.env`) |

`db.env` in this folder holds `DATABASE_URL` for your own PostgreSQL login.
Its database is the application's real database: never drop, reset or
reseed it. Your login may create other databases; use disposable ones,
prefixed with your login name and `_t_`, for anything destructive, and drop
them when done. Keep credentials out of source and logs.

## Use your framework first

Before building any capability, use what your framework or its official
ecosystem provides. Hand-roll only when it doesn't, and say why. Where your
framework ships a migration tool, create the schema with it.

Keep `FRAMEWORK-USAGE.md` at the repository root. List every capability the
application needs — routing, request parsing, typing, database access, schema
creation, configuration, serving the frontend, tests — and for each say
**native** (which facility) or **custom** (and why).

## HTTP

| Operation | Request | Success | Missing record |
|---|---|---|---|
| Health | `GET /api/health` | 200 | – |
| List | `GET /api/todos` | 200 `[{id, title}]` | – |
| Create | `POST /api/todos {title}` | 201 `{id, title}` | – |
| Read | `GET /api/todos/:id` | 200 `{id, title}` | 404 |
| Rename | `PATCH /api/todos/:id {title}` | 200 `{id, title}` | 404 |
| Delete | `DELETE /api/todos/:id` | 204 | 404 |

The id type is your choice. Error body shape is your choice.

## Browser

Controls are found by accessible role and name:

- textbox **New todo title** and button **Add**
- a **list** with one **listitem** per Todo, showing its title as text
- in each item: buttons **Rename** and **Delete**
- while renaming: textbox **Todo title** and buttons **Save** and **Cancel**

## Commands

Root `package.json` scripts, run with `npm run <script>`:

| Script | Does |
|---|---|
| `setup` | Install from the lockfile |
| `migrate` | Apply the schema to the database in `DATABASE_URL`; never resets data |
| `build` | Production build |
| `check` | Typecheck and lint |
| `test` | Your own tests |
| `start` | Production start against the database in `DATABASE_URL`: API and built frontend (at `/`) on port 8102, in the foreground, stopping cleanly on SIGTERM |
| `dev` | Development mode |

Document them in your README with setup and ordinary HTTP usage.

## Acceptance suite

`./acceptance/` in this folder checks the behaviour above. It manages the
application itself: it creates a disposable database with your login, runs
your `migrate` and then `start` with `DATABASE_URL` pointing at it, stops the
process group with SIGTERM and starts it again to check persistence, and
drops the database at the end. So run `setup` and `build` first, and make
sure nothing else is listening on port 8102.

```sh
cd /Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/encore-harness/acceptance
npm ci && npx playwright install chromium
APP_DIR=/Users/siraj/Desktop/NonDropBoxProjects/featherbase-stack-implementations/encore RUNNER=npm PORT=8102 npm test
```

Results and logs land in `acceptance/results/`.

If you believe a check contradicts the requirements, or is ambiguous, say so
in your delivery message rather than working around it.
