# Framework usage

What each need uses, whether it is AdonisJS's own facility, its ecosystem, or
hand-rolled, and why. Sources: docs.adonisjs.com and its llms.txt, read on
2026-10-02. Rows marked *checked* were confirmed with a throwaway probe outside
the repository. This file is updated as slices land; a planned choice that
changes is recorded with the reason.

## Framework and first-party packages

| Need | Choice | Notes |
|---|---|---|
| App skeleton | AdonisJS 7.5 official **React starter kit** (`create-adonisjs --kit=react`): Inertia 3, React 19, Vite 8, TypeScript 6 | Node 24 (mise LTS 24.12) |
| Routing, controllers, middleware | `@adonisjs/core` router, `#generated/controllers`, named routes, `auth` and `guest` middleware from the kit | |
| HTTP context, IoC container, services | Constructor injection with `@inject()`; modules are container-resolved classes; a request-scoped `Rights` cache bound in `container_bindings_middleware` | |
| Database, ORM, migrations | **Lucid 22**: migrations and models for the app's tables; `db.transaction` and savepoints; `trx.schema` (the Knex schema builder bound to a transaction) for runtime DDL; the query builder for runtime tables | Runtime tables live in the `data` schema, so the generated schema classes skip them (*checked*) |
| Validation | **VineJS 4** validators for every request: upload (file presence and size), the review draft, start, row edits, group fixes, settings, names | The file's *format* is not validated with `extnames`; see "Hand-rolled" |
| Authentication | **`@adonisjs/auth`** session guard and the kit's login flow; `users` with `hash` (scrypt, the kit default) | Sign-up is closed; users are seeded or made by an admin |
| Authorization | **`@adonisjs/bouncer`**: `TablePolicy`, `ModulePolicy`, `RowToFixPolicy` (rights per row action [R12]) and an `isAdmin` ability, each with a `before` hook for admins; `new Bouncer(user, …)` in the worker; rights passed to Inertia as shared data | The only place a right is decided. `ImportPolicy` arrives with the import history (slice 6) |
| Background imports | **`@adonisjs/queue` 0.6 and `@boringnode/queue` (both pinned exactly), database adapter on the same Postgres**; migration with `createJobsTable`, `createSchedulesTable`, `addDedupColumns`; `ImportJob` with `maxRetries: 0`, `failed()` hook, `.dedup()` per import and attempt (the payload carries the attempt, so Run again's job is never deduplicated away); `stalledThreshold` 30 s set explicitly; worker via `node ace queue:work`; `QueueManager.fake()` in tests that only check dispatch | Justified below. *Checked*: a thrown error calls `failed()` and rolls back the job's transaction; a SIGKILLed worker rolls back too, and the job is recovered by stall detection, not `failed()` |
| Scheduled jobs | `@adonisjs/queue` scheduler (`start/scheduler.ts`): `SweepStalledImports` every minute (marks an import whose worker has had no heartbeat for 30 s Interrupted; it also runs whenever an import or the history is read), and `CleanPendingUploads` daily | Built in F6, changed in slice 7. Schedules are upserted at web boot and run by the worker |
| File storage | **`@adonisjs/drive`** `fs` disk at `storage/` (or `DRIVE_ROOT`), `serveFiles: false`; `moveToDisk` on upload; `drive.use().move` on start; `listAll` and `getMetaData` for the daily cleanup | `DRIVE_DISK` switches to S3 or R2. Tests use a real disk with a root per run (`tmp/test-storage/<db>`), not `drive.fake()`: the slice 7 tests run a worker in a separate process, which a fake can't reach |
| Upload parsing | Body parser multipart (kit config), size limit in `config/bodyparser.ts` and VineJS | |
| Frontend pages | **`@adonisjs/inertia` 5**: typed `inertia.render`, shared data in `inertia_middleware` (my profile settings and admin flag), `usePoll` with a partial reload (`only: ['line']`) for import progress, the Adonis `<Link route routeParams qs>` and `<Form route>` components | |
| JSON requests from pages | **Tuyau** (`@tuyau/core`, the kit's typed client): `client.request(routeName, { body, signal })` for upload, review and start; `credentials: 'include'` (Tuyau then sends the XSRF token), an explicit 120 s `timeout` (ky's 10 s default cut off large requests in an earlier build), files sent as FormData automatically | Chosen over Inertia `useHttp` for the review: `useHttp` keeps the request data as hook state, so a submit right after a change can send the previous draft. Each review request carries a `draftRevision`, and older replies are dropped |
| Serialization | Not used: the import page's line, the review, the history lines and the table view are plain JSON objects built by their modules (types in `shared/`). The history lines' per-line rights come from Bouncer (`ImportPolicy`) as the lines are built, which left nothing for a transformer to add | Corrected again in slice 6: checkpoint 1's row said transformers would come with the history; they didn't, and this is why |
| Errors | The kit's exception handler. `UserFacingException` (self-handling: `{ message, code }` with its status, in every environment) is the base of the import exceptions (`NotASpreadsheet`, `PasswordProtected`, `FileTooLarge`, `UploadNotFound`, `ImportBlocked`, `ImportStopped`). The handler answers any Postgres `DatabaseError` with a generic message, never SQL or paths (F4); `report()` still logs it. bentocache's factory errors are unwrapped (F1) | |
| Events | Not used yet. Automations (7.3) don't exist in this change; when they do, the run will emit `record:saved` per row through `emitter` | Corrected after checkpoint 1 (F11) |
| Caching parsed uploads | `@adonisjs/cache` memory store, keyed by upload id, at most 3 entries and a 15-minute TTL, also holding the memoised column analysis | Optimization only; a miss re-parses. Measured in slice 1 with 50,000 rows |
| Logging | Pino logger from the kit | |
| Security | `@adonisjs/shield` (CSRF, from the kit) | |
| Tests | **Japa 5**, `@japa/plugin-adonisjs`, `@japa/api-client` with `authApiClient`, `sessionApiClient`, `shieldApiClient` (`withCsrfToken`) and `inertiaApiClient` (`withInertia`, `inertiaProps`), `dbAssertions`, **`@japa/browser-client`** (Playwright Chromium) with `authBrowserClient`, `testUtils.httpServer()` and `testUtils.createHttpContext()`, `ApiRequest.addParser` for .xlsx downloads; container swaps for the forced-failure seam | |
| UI kit | **shadcn/ui** on **Tailwind CSS 4** (`@tailwindcss/vite`); `lucide-react` and `sonner` from the kit | Components added with the shadcn CLI. Its utils alias didn't resolve with this layout, so `lib/utils.ts` and the token stylesheet were written by hand. Destructive button and badge colours were changed to tokens that pass contrast in dark mode (axe-checked). File names are snake_case for the kit's lint rule. A small `native_select` (a styled `<select>`) is used where a plain choice is enough, for native keyboard behaviour |
| Dates in code | Luxon (the kit's) for time zones | |

## Why `@adonisjs/queue` with the database adapter

- **It is AdonisJS's own queue.** Since v7 the docs have a Queues guide for
  `@adonisjs/queue` (built on `@boringnode/queue`), with typed job classes,
  container injection, retries, deduplication, a scheduler, a test fake and the
  `queue:work` command. That makes it the community-recommended way now; before
  v7 the choice was the community `@rlanz/bull-queue`.
- **The database adapter needs nothing new.** It uses the Postgres we already
  run. The docs recommend Redis for high throughput, but an import is one job
  per upload, not thousands per second. There is no Redis on this machine,
  and adding one for this job would be infrastructure without need.
- **The risk is that the package is marked experimental.** It is pinned to an
  exact version. The importer depends only on dispatch, `failed()` and stall
  recovery, all of which were probed.
- **Rejected:**
  - `@rlanz/bull-queue` and BullMQ: they need Redis, and they aren't the
    framework's own any more.
  - Running the import inside the HTTP request: it ties the work to a request
    timeout and to the request's process, it can't report progress cleanly, and
    the previous builds lost rows to client timeouts this way.
  - `setImmediate` in the web process: lost on restart, with no recovery.

## Ecosystem libraries (not AdonisJS)

| Need | Library | Why, and what was rejected |
|---|---|---|
| Reading .xlsx, .xls, .csv; writing the .xlsx export; building test workbooks | **SheetJS 0.20.3**, the official CDN tarball vendored as `vendor/xlsx-0.20.3.tgz` so a fresh clone installs offline | The only maintained JavaScript library that reads .xls (BIFF) as well as .xlsx. It exposes the held value, format, shown text and formula, and detects encrypted files (*checked*). Rejected: ExcelJS (no .xls; last release 2024); the npm `xlsx` 0.18.5 (stale, with advisories); `read-excel-file` (.xlsx only, no formats) |
| Exact decimal arithmetic | **decimal.js** | Decimal places, "has decimals", rounding half away from zero; values never pass through floats |
| Phone numbers | **libphonenumber-js**: `parsePhoneNumber(text, country).formatInternational()` when valid; `getCountryCallingCode` for the fallback | Valid numbers get its international layout ("+91 98000 40001"); invalid-for-country numbers use the small fallback rule (Q10) |
| Country and time-zone names | `Intl.DisplayNames`, `Intl.supportedValuesOf('timeZone')` | Built into Node and browsers |
| Email and URL checks | VineJS `vine.helpers.isEmail` and `vine.helpers.isURL` | Same rules as the app's own validators. *Checked*: `a@acme.in` passes and `kovai@` fails; `acme.in` and `https://kovai.in` pass and `12` fails |
| Name closeness for the destination ranking | **fastest-levenshtein** | Deterministic edit distance, as research.md asks |
| Accessibility checks in browser tests | **@axe-core/playwright** | Contrast and labels, in light and dark |

## Hand-rolled, and why

| What | Why the framework or a library doesn't cover it |
|---|---|
| **File format sniffing** (zip, compound file, UTF-8 text) | The body parser detects type by magic bytes: an .xls *and* a password-protected .xlsx are both reported as `cfb`, so VineJS `extnames(['xlsx','xls','csv'])` would reject real .xls files and could not tell a locked workbook apart (*checked* in the body parser source). SheetJS will "read" a JPEG as one text cell (*checked*). The spec needs two exact messages, so a few lines check the leading bytes. |
| **Excel serial dates to milliseconds** | SheetJS's `SSF.parse_date_code` rounds to the second, which dropped milliseconds in an earlier build. About 15 lines: epoch offset, the 1900 leap-year bug, the 1904 system, rounding to the ms; Luxon applies the time zone. |
| **Readers per column type** (`app/values/`) | This is the product's own rule set (`tables/reading-cell-values`); no library defines "fits" this way. |
| **Number format parsing** (decimal places, percent, currency symbol from `z`) | SheetJS gives the format string but not its parts. A small parser for `0.00%`, `"₹"#,##0.00`, `[$₹-4009]`, `[$$-409]`. |
| **Text date order per column** | The spec's rule (one order per column, decided from unambiguous values, the majority on conflict, my own order when every value could be either) is not a library behaviour. Luxon validates each date. |
| **Phone tidying fallback** | For a number libphonenumber doesn't consider valid for the country (the spec's Sri Lanka example), keep the grouping, drop the trunk 0, separators become spaces, prefix +code (Q10). |
| **Type suggestion** | The spec's ordered 90% table. |
| **Per-table import serialization** | One Postgres call, the blocking `pg_advisory_xact_lock`, inside the import's transaction, after an autocommit "Waiting for another import…" progress note. `@adonisjs/lock`'s database store keeps lock rows outside the transaction, so a crashed worker would leave the lock held until its TTL. The transaction-scoped advisory lock is released by Postgres on commit, rollback or crash. |
| **Batch writes with a unique-violation fallback** | Lucid's `createMany` saves one model at a time, and runtime tables have no models. The batch insert uses the query builder; the fallback retries a failed batch row by row in savepoints. |
| **`normalizeKey()` and its SQL twin** | The unique index needs the same normalization the app applies; one TypeScript definition plus the generated SQL expression, cross-checked by a unit test. |
| **Excel date format to a Luxon pattern** (`app/values/date_format.ts`, V8) | A date is shown as its cells show it. SheetJS formats one value at a time (`SSF.format`), but the column must keep a pattern to show stored dates later, in the browser too; Luxon formats with a pattern, and the converter maps Excel's `dd/mm/yyyy`, `d mmm yyyy` and the like to it |
| **Updates as one `UPDATE … FROM (VALUES …)` per chunk, "unchanged" decided with `IS DISTINCT FROM`** | Lucid updates one model at a time, and runtime tables have no models. One statement per chunk keeps 50,000 updates fast, and deciding "changed" in SQL makes the preview and the run agree exactly (numbers compare as numbers) |
| **Worker heartbeat and attempt numbers** (`app/imports/status.ts`, `sweep.ts`) | The queue recovers a stalled job (once) but can't tell the app that an import's worker is gone, nor stop a late worker from committing. A 5 s heartbeat, a 30 s sweep, and attempt-guarded writes do both |
| **Throwaway test database and free port** (`bin/test.ts`, `tests/support/test_database.ts`) | Japa and Lucid migrate and truncate, but do not create a database per run. Each run creates `<TEST_DB_PREFIX><random>` before the app reads its environment, picks a port with `net.listen(0)`, and drops the database (`WITH (FORCE)`) in the runner's teardown |
| **State reset between tests** (`tests/support/state.ts`) | `testUtils.db().truncate()` returns a teardown instead of truncating at once, and doesn't know the `data` schema. The reset drops and recreates `data` and truncates the public tables (ids restarted) |
| **An in-process queue worker for tests** (`tests/support/worker.ts`) | `@adonisjs/queue` exports no way to start a worker in-process (`resolveAdapters` is internal). About 20 lines mirror `queue:work`, so container swaps reach the job |
| **`date` columns read as text** (`start/pg_types.ts`) | node-pg turns a Postgres `date` into a local-midnight JavaScript Date, which can shift the day; one type parser returns the "YYYY-MM-DD" text. A second reads `bigint` (int8) as a Number, for counts and ids, which node-pg returns as strings; every value fits in 2^53 |
| **Route id matcher** (`start/routes.ts`) | `router.matchers.number()` lets ids past 2^31 reach Postgres; a 1–9 digit matcher keeps every id in an integer column's range (F4) |
| **Time zone names** (`shared/person.ts`) | ICU and browsers still list some renamed zones by old names (Asia/Calcutta); a small map keeps the current name (F9) |
| **`FOR KEY SHARE` on the import row** (`rows_to_fix.ts`) | Lucid's query builder offers `forShare` and `forUpdate` only; a fix needs KEY SHARE, so undo's `FOR UPDATE` excludes it while progress writes pass [R8]. One raw statement |
| **Traceability check** (scenarios against test names) | A short script over the spec files and `node ace test --list`-style output; no framework tool exists. |
