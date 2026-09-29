# Design

Agreed with the owner on 2026-09-29.

## Starting point

The official Encore **`ts/react-starter`** template (`encore app create
--example=ts/react-starter`): an Encore.ts backend under `api/` and a React +
Vite + Tailwind frontend under `src/`, with `npm run gen` producing a typed
client in `src/lib/client.ts`. Tailwind stays. The starter's demo (the
"Encore.ts + React" counter page and `api/counter.ts`) was shown to the owner
before being replaced by the todo list.

## Facilities

| Capability | Facility | Native / custom |
| --- | --- | --- |
| Schema | `SQLDatabase` with numbered `migrations/*.up.sql`; `encore run` applies them | native |
| Operations | `api()` endpoints with TypeScript request/response types, checked at runtime by Encore | native |
| Title rule | Trim in the handler, reject blank with `APIError.invalidArgument`. Encore's validators can reject but not trim | custom (small) |
| Hiding internals | Service middleware turns any error that isn't an `APIError` into `APIError.internal` with a fixed message | native facility, custom rule |
| Browser client | `encore gen client` → `src/lib/client.ts` | native |
| Serving the UI | `api.static` serves the Vite build from Encore on port 8102 | native |
| Server tests | Vitest under `encore test`, which provisions throwaway test databases | native |
| Browser tests | Playwright against `encore run` in a separate Encore infra namespace | official ecosystem |

## Operations

- `GET /todos` → `{ todos: Todo[] }`, newest first (`ORDER BY id DESC`).
- `POST /todos` `{ title }` → `Todo`.
- `PATCH /todos/:id` `{ title?, done? }` → `Todo`.
- `DELETE /todos/:id`.

`Todo` is `{ id, title, done }`. A missing todo answers `not_found` (see the
upstream log, item 2).

## UI

One React component using the generated client. The list has three states:
loading, couldn't load, loaded. Only the loaded state can show "No todos yet"
or "No done todos". Filters and their counts are computed in the browser from
the full list, so a change updates the view and counts at once. The filter is
not kept in the URL; the page opens on All.

## Databases

Encore's own local Postgres (Docker) for development, tests and start. Tests
never touch the development data: `encore test` makes its own databases, and
browser tests run in a separate namespace.

`db.env` (the real database on localhost:5432) isn't used in change 01.
Running against it through a self-hosted build and a separate migrate command
is deferred to change 03, where ENGINEERING.md first requires a migration
command separate from startup.

## Errors don't reveal internals

A probe showed that when a handler throws an ordinary error, Encore returns
`"message": "an internal error occurred"` but also sends the original error
text in `internal_message`. For a NUL title this was the Postgres error. The
database stays the one that rejects NUL titles. The middleware above replaces
the error, so no database text reaches the client. The UI shows "This title
can't be saved." when saving a title fails.

## Trade-offs

- Fetching the full list and filtering in the browser is simple and instant,
  and fine at this scale.
- Serving the built UI from Encore gives one origin and no CORS. For hot
  reload during development, the starter's Vite dev server can run on 5202.
- Encore-managed databases keep everything native but leave `db.env` unused
  until change 03.
