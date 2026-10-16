# Framework usage (Loco 1.2.0)

What this build takes from Loco and its stack, and what is hand-rolled and
why. Kept current as slices land; the design is in
`openspec/changes/import-excel-or-csv/design.md`.

## Generated with
`loco new --name featherbase --db postgres --bg queue-postgres --assets clientside --allow-in-git-repo --os macos`
(loco CLI 1.2.0). The app ships its version-matched agent skill in
`featherbase/.claude/skills/loco/`. Every model, the worker, the controllers
and the `prune_uploads` task were made with `cargo loco generate …`, then
edited; entities come from `cargo loco db entities` (needs `sea-orm-cli` 2.x
and the `rustfmt` component — see Friction).

## From the framework
| Need | Loco / stack facility |
|---|---|
| Routing, handlers, params | Loco controllers (Axum underneath), `cargo loco generate controller` |
| ORM, migrations | SeaORM 2 entities and migrations (`cargo loco generate model/migration`, `db entities`) |
| Runtime tables and columns | sea-query 1.0 builders (SeaORM's query layer), identifiers from ids only |
| Sign-in | Loco auth: users model, `hash`, JWT, `auth::JWTWithUser` extractor |
| Validation | `Validatable` / `validator` (Loco's), including email |
| Background import | `BackgroundWorker` + `perform_later` on the Postgres queue (`queue-postgres`): durable, no extra service, no automatic retry, reaper off; enqueued only after the line's transaction commits; `num_workers: 4` so an import waiting for another into the same table doesn't block imports into other tables (head-of-line trade-off); run with `cargo loco start --all` |
| Connection pool | Loco `database` config: `max_connections` ≥ 3 × workers + 10 in every environment (the template's 1 deadlocks a worker that needs a second connection), short acquire timeout |
| Job waiting and progress | queue status + `import_progress` polled by the SPA |
| Original files | `ctx.storage` (local disk driver in dev, memory in tests) |
| Caching parsed sheets | an LRU of `Arc<Sheet>` in `ctx.shared_store` (Loco's typed app-state slot), not `ctx.cache`, which serialises every value to a string and caps entries, not bytes |
| Scheduled cleanup | Loco `Task` (`prune_uploads`) + a `scheduler:` block in `config/<env>.yaml`, run by `cargo loco start --all` |
| Settings, failure injection | `config/<env>.yaml` → `ctx.config.settings` |
| Seeds | Loco fixtures + `cargo loco db seed` |
| Tests | `loco_rs::testing` (`request::<App>`, `boot_test`, `seed`), `serial_test`, `ForegroundBlocking` workers; one throwaway database per run, cleaned by `Hooks::truncate` (which also drops the `data` schema) instead of `dangerously_recreate` |
| Request size limit | Loco `limit_payload` middleware (64 MB cap; the app's own 50 MB check gives the spec's message) |
| Frontend | Loco's clientside template: React 19, Vite, react-router, TanStack Query, `ts-rs` bindings |
| UI kit | Tailwind CSS v4 + shadcn/ui, added to that frontend |

## Crates added, and why Loco doesn't cover them
| Crate | For |
|---|---|
| calamine | reading .xlsx values, formulas, errors, hidden sheets, streamed cell by cell into sparse rows. .xls is refused (V9 revised): calamine gives no number formats for it |
| ssfmt | Excel number-format codes: the text Excel shows, and parsing a code into decimals / percent / currency / date order |
| csv | reading .csv |
| rust_xlsxwriter | exporting Rows to fix; writing test workbooks |
| phonenumber | phone validity and international layout per country |
| strsim | Levenshtein for suggesting an existing table |
| bigdecimal | exact numeric values (Postgres `numeric`) |
| chrono-tz | reading times in a person's time zone |
| zip, quick-xml | the xlsx format sidecar (already calamine dependencies) |
| cfb | only to tell a password-protected .xlsx (`EncryptedPackage`) from an old .xls; no BIFF parsing |

## Hand-rolled, and why
| What | Why |
|---|---|
| xlsx number-format sidecar (styles.xml + each cell's style index) | calamine keeps only "date or not" per cell; the spec needs percent, currency, decimals and `00000`. Checked against calamine's positions, falls back to General |
| `normalise_key` and the hidden `k_<id>` key columns | one normalisation in Rust instead of a second, collation-dependent one in SQL |
| Rights (`access`) | Loco has authentication but no authorization layer |
| Per-table import lock, lock order and crash liveness | Postgres advisory locks (session lock per import, two-key table locks); Loco's queue has no per-key serialisation, and its job status can't tell a crash from a dequeue in progress |

## Friction met (Loco 1.2.0 / Rust)
- `cargo loco db entities` fails with "Fail to format file" and a duplicate
  `ActiveModelBehavior` impl when the `rustfmt` component isn't installed:
  Loco strips sea-orm-cli's empty impl by matching the *formatted* text.
  Fix: `rustup component add rustfmt`. Loco also refuses sea-orm-cli 1.x.
- The template sets `max_connections: 1`; raised to 30 (design review item 1).
- `cargo loco generate scheduler` writes `config/scheduler.yaml`, but
  `start --all` reads the `scheduler:` block of the environment config and
  fails with `Scheduler(Empty)` otherwise; the block lives in
  `config/development.yaml` / `production.yaml`.
- The template's SPA API client expects `{code, message}` errors; Loco renders
  `{error, description}`. The client reads `description`.
- An error from `cargo loco db entities` prints the database URL, password
  included; run it with output filtered.
- Loco's migration helper pluralises table names (`rows_to_fix` →
  `rows_to_fixes`); the migration renames it back, since the domain calls it
  "Rows to fix".
- `cargo loco generate migration` can't infer a change from a name such as
  `AddPhaseToImportProgresses`; the migration body is written by hand.

- `cargo loco generate model row_comments … rows_to_fix:references` also
  pluralises the referenced table (`rows_to_fixes`) and fails to migrate; the
  reference is written out in the migration. `cargo loco db entities` then
  writes a stub `src/models/rows_to_fix.rs` beside the `rows_to_fix/`
  module; it is deleted.
- Tests run jobs with `ForegroundBlocking` (inside the request), so worker
  concurrency (head-of-line with 4 workers) is not exercised by any test.
- `@playwright/test` 1.63.0 drives the browser suite (`scripts/e2e.sh`); it
  is not part of Loco.

## Added since slice 1
| Crate | For |
|---|---|
| phonenumber | phone validity and international layout (libphonenumber port) |
| csv | reading .csv (VERIFY-1 K3) |
| validator (Loco's) | email addresses |
