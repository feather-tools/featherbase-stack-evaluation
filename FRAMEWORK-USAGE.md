# Framework usage (Loco 1.2.0)

What this build takes from Loco and its stack, and what is hand-rolled and
why. Kept current as slices land; the design is in
`openspec/changes/import-excel-or-csv/design.md`.

## Generated with
`loco new --name featherbase --db postgres --bg queue-postgres --assets clientside`
(planned; slice 1). The app ships its version-matched agent skill in
`.claude/skills/loco/`.

## From the framework
| Need | Loco / stack facility |
|---|---|
| Routing, handlers, params | Loco controllers (Axum underneath), `cargo loco generate controller` |
| ORM, migrations | SeaORM 2 entities and migrations (`cargo loco generate model/migration`, `db entities`) |
| Runtime tables and columns | sea-query 1.0 builders (SeaORM's query layer), identifiers from ids only |
| Sign-in | Loco auth: users model, `hash`, JWT, `auth::JWTWithUser` extractor |
| Validation | `Validatable` / `validator` (Loco's), including email |
| Background import | `BackgroundWorker` + `perform_later` on the Postgres queue (`queue-postgres`): durable, no extra service, no automatic retry, reaper off |
| Job waiting and progress | queue status + `import_progress` polled by the SPA |
| Original files | `ctx.storage` (local disk driver in dev, memory in tests) |
| Caching parsed sheets | `ctx.cache` (in-memory driver) |
| Scheduled cleanup | Loco `Task` + scheduler entry (`prune_uploads`) |
| Settings, failure injection | `config/<env>.yaml` → `ctx.config.settings` |
| Seeds | Loco fixtures + `cargo loco db seed` |
| Tests | `loco_rs::testing` (`request::<App>`, `boot_test`), `serial_test`, `ForegroundBlocking` workers |
| Request size limit | Loco `limit` middleware in config |
| Frontend | Loco's clientside template: React 19, Vite, react-router, TanStack Query, `ts-rs` bindings |
| UI kit | Tailwind CSS v4 + shadcn/ui, added to that frontend |

## Crates added, and why Loco doesn't cover them
| Crate | For |
|---|---|
| calamine | reading .xlsx / .xls values, formulas, errors, hidden sheets |
| ssfmt | Excel number-format codes: the text Excel shows, and parsing a code into decimals / percent / currency / date order |
| csv | reading .csv |
| rust_xlsxwriter | exporting Rows to fix; writing test workbooks |
| phonenumber | phone validity and international layout per country |
| strsim | Levenshtein for suggesting an existing table |
| bigdecimal | exact numeric values (Postgres `numeric`) |
| chrono-tz | reading times in a person's time zone |
| zip, quick-xml, cfb | the format sidecar (already calamine dependencies) |

## Hand-rolled, and why
| What | Why |
|---|---|
| Number-format sidecar (xlsx styles, xls BIFF XF records) | calamine keeps only "date or not" per cell; the spec needs percent, currency, decimals and `00000` |
| Rights (`access`) | Loco has authentication but no authorization layer |
| Per-table import lock and crash liveness | Postgres advisory locks; Loco's queue has no per-key serialisation |
| Minimal .xls writer (tests only) | no Rust crate writes .xls; tests must generate their files |
