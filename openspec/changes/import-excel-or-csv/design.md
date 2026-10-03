# Design: import from Excel or CSV (Loco build)

How this change is built on **Loco 1.2.0** (Rust, Rails-style) with SeaORM 2,
Postgres 17, Loco's Postgres job queue, and a React 19 + Vite SPA with
shadcn/ui and Tailwind CSS. The specs are the authority on behaviour; this file
says how it is built and why. Every framework choice, and everything
hand-rolled, is also listed in `FRAMEWORK-USAGE.md` at the repo root.

Facts this design relies on were checked against the released crates
(`loco-rs 1.2.0`, `loco 1.2.0`, `calamine 0.36.1`, `sea-query 1.0.2`,
`ssfmt 0.1.2`) and a throwaway spike (since deleted), not against docs alone.

## 1. Shape of the app

`loco new --name featherbase --db postgres --bg queue-postgres --assets clientside`,
in `featherbase/` at the repo root. That gives: Loco auth (JWT) with a users
model, SeaORM migrations and generated entities, the Postgres job queue, the
storage layer, request-test helpers, and `frontend/` (React 19 + Vite +
react-router + TanStack Query) with `ts-rs` bindings generated from the Rust
DTOs. Tailwind CSS v4 and shadcn/ui are added to that frontend.

**Why the Postgres queue.** Loco offers `async` (in-process, not durable),
`queue-redis`, `queue-postgres`, `queue-sqlite` and `blocking`. An import must
survive the browser closing and must be visible as Queued while it waits, so it
needs a durable queue; the database is already Postgres, so `queue-postgres`
adds no service (no Redis). Its table `pg_loco_queue` is dequeued with
`FOR UPDATE SKIP LOCKED`; a failed job is marked `failed` and is **not**
retried automatically, and the stale-job reaper is opt-in. We leave the reaper
off, because the spec wants a crashed import to show "Interrupted" with "Run
again", not to re-run by itself (section 5.4). Tests use `ForegroundBlocking`
so a job runs inside the request and assertions don't race the queue.

**Where code lives.** Loco's doctrine is Rails': domain logic lives on models,
no `services/` folder, thin controllers. The import is domain logic that spans
several tables, so its modules sit under `src/models/` the way Rails keeps
plain Ruby objects in `app/models/`. Controllers parse, call one module
function, and render a DTO from `src/views/`; entities never go on the wire.

## 2. Module map

Each module is deep: a small interface over a lot of behaviour. Arrows are
"uses". Nothing calls a module's inner files directly.

```
controllers (thin) ──► spreadsheet_import ──► workbook
        │                    │       └──────► cell_values ◄── rows_to_fix
        │                    ▼                     ▲              │
        ├──────────────► records ◄─────────────────┴──────────────┘
        │                    │
        ├──────────────► table_design ──► (runtime DDL, sea-query)
        └──────────────► access  (every entry point asks it first)
workers/import_worker ──► spreadsheet_import::run
```

### 2.1 `workbook`: read a file into cells
```rust
Workbook::open(file_name: &str, bytes: Bytes) -> Result<Workbook, FileProblem>
workbook.sheets() -> &[SheetInfo]          // name, hidden, filled rows, header-ish
workbook.chosen_sheet() -> Option<&str>    // the spec's sheet rule (V3: ≥2 filled header cells)
workbook.read_sheet(name) -> Result<Sheet, FileProblem>

Sheet { rows: Vec<SheetRow> }              // SheetRow { number: u32 /* 1-based */, cells: Vec<Cell> }
Cell  { held: Held, format: CellFormat }
Held  = Empty | Text(String) | Number(f64) | Bool(bool) | DateTime(ExcelSerial)
      | Error(String /* "#N/A" */) | FormulaWithoutValue
cell.shown() -> String                     // the text Excel shows (format applied)
CellFormat = General | Number{decimals, thousands} | Percent{decimals}
           | Currency{currency, decimals} | Date{order, time: Option<Precision>}
           | Text | Other(code)
FileProblem = NotASpreadsheet | PasswordProtected | TooLarge | TooManyRows(n)
```
Hidden inside: sniffing by content (zip, OLE/CFB, text) rather than the file
extension; calamine; the format sidecar; ssfmt; the `csv` crate; empty-row
skipping; the 50 MB and 50,000-row limits.

### 2.2 `cell_values`: read one cell into one column (the shared feature)
```rust
read(cell: &Cell, column: &ColumnSpec, how: &ReadingChoices, links: &LinkIndex) -> Reading
Reading = Blank | Fits { value: Value, tidied: Option<Tidy> } | DoesNotFit(Reason)
display(value: &Value, column: &ColumnSpec) -> String
infer(cells: &[&Cell], column_type, me: &UserSettings) -> ColumnDefaults
          // decimals, currency, date order, time shown to, percent reading,
          // merged spellings — each with its note ("as most cells show")
```
`Value` is typed (`Text`, `Whole(i64)`, `Decimal(BigDecimal)`, `YesNo`,
`Date`, `Instant` (UTC, ms), `Choice`, `Choices`, `Link(record id)`), so
nothing downstream re-parses strings. `Tidy` (trimmed, https:// added, phone
tidied, spelling merged) feeds the review's counts and "Keep …" overrides.
`ReadingChoices` holds exactly what `import_columns` stores (date order, time
zone, phone country, percent reading, kept-as-written), which is how a typed
fix in Rows to fix is "read as the import read it": the same `read` with a
`Cell` built from the typed text and the import column's stored choices.

One file per type behind that interface: `text`, `numbers` (Whole, Number,
Currency), `percent`, `dates` (incl. text dates), `yes_no`, `choices`,
`contact` (Email, URL, Phone), `links`, `formulas`/errors, plus `reasons`
(the exact wording table) and `display`. Each type's spec table is one
table-driven unit test.

### 2.3 `spreadsheet_import`: the pipeline
```rust
review(db, me: &Actor, upload: UploadId, choices: Option<ImportChoices>) -> Review
start(ctx, me, upload, choices, previewed: PreviewCounts, typed: Option<u64>) -> ImportLine
run(ctx, import_id)                         // the worker body
run_again(ctx, me, import_id) -> ImportLine
history(db, me, scope) / undo_warning(db, me, id) / undo(db, me, id)
```
`review` is stateless: it takes the upload and the choices so far (or none),
fills every default the spec names (sheet, header row, destination, module,
types, decimals, currency, date order, time zone, phone country, match column,
mode, display column), marks each as "chosen for you" or "Chosen by you", and
returns the column review (samples as stored, fit counts, notes), and the
preview (counts in spec order, grouped reasons, left-out wording, the Import
button label, the update warning). Internally it is parse → header → map →
check → preview; callers never see the steps. `run` executes the same plan
against the table **as it is when the job starts** and applies it. Preview and
run share one planner, so they can only differ because the table changed.

Inner parts: `header` (first row with ≥2 filled cells, blank and repeated
names), `destination` (match ranking with `strsim` Levenshtein, name cleaning,
"name taken"), `type_suggestion` (the ordered 13-type table, 90 % rule,
leading zeros, mostly-numbers, long text, choice quarter rule), `mapping`,
`plan` (per-row outcome: add / update / unchanged / to fix with ordered
problems), `apply`, `history`, `undo`.

### 2.4 `records`: the one row-save path
```rust
save(txn, table: &TableDef, actor, writes: Vec<RowWrite>, why: SaveNote) -> Vec<SaveResult>
RowWrite  = Add(Values) | Update { id, expected_version: Option<i32>, changes: Values }
SaveResult = Saved { id, version } | Refused(Vec<Problem>)  // table-rule problems
rules(txn, table) -> TableRules             // check without writing (used by the planner)
```
Import (batches of 1,000), Fix a row, group fixes and Fill all all go through
`save`. It checks required, key/unique (normalised: lower case, all spaces
removed), and link targets; bumps `version`; writes a history entry (who,
when, old → new, and a note such as "rounded"); and after the write re-checks
waiting rows of the same table that hold the same key, unique or linked value
(`rows_to_fix::recheck`), so they show "Fits now". The unique index in the
database is the final guard (section 5.3).

### 2.5 `table_design`: modules, tables, columns, trash
```rust
create_table(txn, me, module, name, columns, display, key) -> TableDef
add_column / make_long_text / add_option / change_rules
trash(txn, me, table) / restore(txn, me, table)
TableDef::load(db, id)                       // columns, rules, design_version
```
The only module that issues DDL (section 8). Every design change takes the
table's lock with `pg_try_advisory_xact_lock`; when an import holds it, the
change is refused with "An import into <table> is running; try again in a
moment." Every change bumps `tables.design_version`.

### 2.6 `rows_to_fix`
```rust
list(db, me, table, filter) / edit(db, me, row, cell edits, expected_version)
save(db, me, row) / group_fix(db, me, table, fix, rows) / discard / assign / comment
assignees(db, table, rows) / export(db, me, table, filter) -> Bytes (.xlsx)
recheck(txn, table, touched values)          // called by records::save
```
A row stores original cells (by file column), current cells (by table column),
its intended action and matched record, ordered problems, status, assignee,
`version`. Each edit re-reads the cell with `cell_values::read` and the
import's stored choices, re-runs table rules, and stores the new problems.
Saving goes through `records::save`.

### 2.7 `access`: rights
```rust
Access::load(db, &user) -> Access
access.can(table, Right::{View, Add, Edit, ChangeColumns, Own}) -> bool
access.can_create_tables(module) / access.is_admin()
access.require(table, right)? -> Result<(), Error>   // 403, or 404 when not viewable
```
Rights per table per user (`table_rights`) and per module (`module_rights`);
Viewer, Editor, Owner and Admin are presets (V1). Whoever creates a table gets
Own (which implies the rest).

### 2.8 Controllers, worker, task
Controllers: `auth` (Loco's), `me` (profile), `modules`, `tables` (read-only
view, record panel with history and comments, trash), `uploads`, `imports`
(review, start, status, history, run again, undo, download), `rows_to_fix`,
`admin_imports`. Worker: `ImportWorker { import_id }` → `spreadsheet_import::run`.
Task: `prune_uploads` (uploads never imported, older than a day), on Loco's
scheduler.

## 3. Data model (fixed tables, SeaORM migrations)

From Loco: `users`, extended with `is_admin`, `time_zone`, `date_order`,
`country` (blank = use the browser's, sent by the SPA with each request that
needs it).

`modules`; `tables` (module, name, key column, display column, owner,
`design_version`, `deleted_at/by`; unique `(module_id, lower(name))` where not
deleted); `columns` (table, position, name, type, required, unique, default,
options, link_to, decimal places, currency, date order, time shown to);
`table_rights`; `module_rights`; `record_changes` (table, record, version,
who, when, kind, changes jsonb, note); `record_comments`; `uploads` (id uuid,
who, file name, size, storage key, created_at); and the change's own four:
`imports`, `import_columns`, `added_records`, `rows_to_fix` (+
`row_to_fix_comments`), shaped as `data-model.md` says. Plus
`import_progress (import_id, done, total)`, kept apart from `imports` so
progress writes never contend with the import's own row (section 5).

`imports.table_id` is `ON DELETE SET NULL` and the line keeps `table_name`,
so history survives a table deleted for good.

## 4. Parsing files

**Library: calamine 0.36** (the standard Rust spreadsheet reader) for values:
xlsx and xls cells, typed numbers, booleans, error cells (`#N/A` →
`Data::Error`), formula text (`worksheet_formula`) beside cached values (a
formula cell whose value is empty or missing is `FormulaWithoutValue`, "has no
saved value"), sheet visibility (`sheets_metadata` → Hidden), date cells
rounded to the millisecond (`to_ymd_hms_milli`: 09:14:59.9999 → 09:15:00.000,
checked in the spike), and password detection (encrypted OOXML is a CFB with
`EncryptedPackage`; BIFF has `FILEPASS`).

**The gap: calamine does not expose number formats.** It reduces each cell's
format to date / duration / other, which loses percent, currency, decimal
places and `00000`. The spec needs all four. So a small **format sidecar**,
hand-rolled, maps each cell to its Excel format code:
- xlsx: read `xl/styles.xml` (`numFmts`, `cellXfs`) and stream the sheet XML
  for each `<c r= s=>`, with `zip` and `quick-xml` (calamine's own
  dependencies, same versions). Spiked: `0.0%`, `0.00%`, `[$₹-4009]#,##0.00`,
  `"$"#,##0.00`, `00000`, `dd/mm/yyyy hh:mm` all came back correctly.
- xls: walk the BIFF8 workbook stream (via the `cfb` crate, also a calamine
  dependency) for `FORMAT`, `XF` and the cell records' XF index. About 150
  lines; covered by tests that write .xls files.

**Format codes → meaning and display: `ssfmt`** (an ECMA-376 number-format
engine, tested against SheetJS SSF). It renders "the text Excel shows"
(`42` with `00000` → "00042"; spiked) and its parsed AST gives us percent,
decimals, thousands and currency literal; a small mapping turns the currency
literal into ₹ / Rs / $ / € / £ / ¥, and date tokens into day/month order and
time precision.

**CSV: the `csv` crate**, UTF-8, every value `Held::Text`, format General.

**Numbers** are kept as the held f64 rounded to 15 significant digits
(`{:.14e}` → `BigDecimal`, stored as Postgres `numeric`), so 0.1+0.2 → 0.3 and
1.23E-16 survive. **Phones**: the `phonenumber` crate (libphonenumber port)
decides "valid for the country" and the international layout; the fallback
layout in the spec is ours. **Email**: Loco's `validator` (`ValidateEmail`).

**Test files are generated by the tests**: xlsx with `rust_xlsxwriter`
(formats, formulas with results, error results, hidden sheets); a formula
saved without a value by removing its `<v>` from the written zip; .xls with a
minimal BIFF8 writer in test support (no Rust crate writes .xls); a
password-protected workbook as a CFB file with an `EncryptedPackage` stream.

Parsing a 50,000-row sheet happens on every review call, so the parsed `Sheet`
is kept in Loco's in-memory cache (`ctx.cache`, keyed by upload, sheet) for a
few minutes. If its serialisation cost turns out too high for 50,000 rows, the
fallback is an LRU held in `ctx.shared_store`; FRAMEWORK-USAGE.md will record
which and why.

## 5. Running an import

### 5.1 Request or job
Upload (`POST /api/uploads`, multipart) stores the file and returns sheets and
the first rows. Review and preview are synchronous requests: they compute but
never write (pure reads, so "I cancel" leaves sequences untouched). Pressing
Import (`POST /api/imports`) checks rights and the refusals the spec allows
(a mapped column gone, the table removed, a right lost, an update over 1,000
rows not typed), inserts the `imports` line (status **queued**) with its
`import_columns` and the previewed counts, copies the upload to the import's
storage key, and enqueues `ImportWorker::perform_later(import_id)`. It returns
at once. Every import, small or 50,000 rows, runs as a job, so there is one
path.

### 5.2 Progress
The SPA polls `GET /api/imports/:id` (TanStack Query `refetchInterval`) for
status and `import_progress`; the worker writes progress after each batch of
1,000 rows on its own autocommit connection, so it is visible while the
import's transaction is still open: "12,000 of 50,000 imported". Polling also
makes "close the browser" a non-event: the job doesn't belong to a request.

### 5.3 Transactions: all or nothing, never half a row
`run` opens **one transaction** for the whole import:
1. `pg_advisory_xact_lock` on the import itself (proof of life, 5.4), then on
   the destination: the table id, or for a new table its module and
   normalised name. A second import of the same table blocks here and stays
   **Queued**; when it gets the lock it sets **Importing**.
2. Re-check the importer's rights and the destination; a new table whose name
   is now taken stops as Interrupted with "Purchasing already has a table
   called Suppliers." (the unique index on table names backs this up).
3. Create the table / add columns (Postgres DDL is transactional), build the
   plan against the current table, and apply it in batches through
   `records::save`, writing `added_records`, record history and `rows_to_fix`
   in the same transaction.
4. Set the line to **done** with its counts, then commit.

Any error, a forced failure (a `settings.imports.fail_after_row` config value
used by the test), or a crash rolls everything back: no table, column, row,
row to fix or added record exists. Then, on a separate connection, the line is
marked **Interrupted** with why, ready for Run again (which re-enqueues the
same line with its stored choices and file). A row is never half-saved because
its record, history entry and added-record mark are written by one statement
batch inside that transaction, and a row that fails a rule is written only as
a row to fix.

A batch insert that hits the unique index (a person typed the same key into
the table during the import) rolls back to a savepoint and re-saves that batch
row by row, so the offending row goes to Rows to fix with "already exists" and
the rest go in.

### 5.4 A crashed worker
If the process dies, Postgres drops its connection, rolls back the
transaction and releases its locks; the queue row stays `processing`. When a
line says Queued or Importing, the status endpoint checks liveness: the job
is `processing` in `pg_loco_queue` but the import's advisory lock is free →
nobody is running it → the line becomes Interrupted ("The server stopped
during the import."). A job still `queued` in the queue is just waiting.

### 5.5 50,000 rows
Parsing about 1–2 s, planning in memory, writes as multi-row INSERTs of 1,000
rows (sea-query, bound values). One transaction of 50,000 rows is well within
Postgres' comfort. The 50,000 limit counts filled rows only.

## 6. Versions and concurrency

- **Records** carry `version`. An update from a fix compares the version it
  read (`WHERE id = $1 AND version = $2`); 0 rows updated means someone else
  saved first.
- **Rows to fix** carry `version` too: "Asha changed this row while you were
  editing it. Your change wasn't saved." and the row as it is now.
- **Table changed after the preview** (V6): the job re-plans against the
  current table; extra rows that no longer fit go to Rows to fix, and the
  summary compares with `previewed_to_fix` stored at start: "2 more rows went
  to Rows to fix because the table changed after the preview". Start refuses
  only a mapped column gone, a removed table, or a lost right ("Notes no
  longer exists in Products; start a new import.").
- **Two imports into one table**: serialised by the table lock (Queued).
  **Import vs. column change or undo**: refused while an import holds the lock.
  **Typed saves during an import**: allowed; the unique index and the
  savepoint fallback keep keys unique.
- **Two people fixing at once**: row versions; group fixes lock the rows they
  touch (`SELECT … FOR UPDATE`) and skip rows changed since they were listed.
- **Undo vs. links**: link columns are `ON DELETE RESTRICT`; undo first counts
  linking rows and refuses with "<n> rows of <table> link to rows this import
  added." The constraint backs it up.

## 7. Where original files are stored

Loco's storage layer (`ctx.storage`): the local-disk driver with a prefix from
config (`storage/` under the app, gitignored) in development, the in-memory
driver in tests. Uploads go to `uploads/<uuid>`; on Import the file is copied
to `imports/<import id>/original` and kept forever (spec 5). Downloads stream
it back with its original file name, for people who can edit the table.

## 8. Runtime tables and columns, safely

Each user table is a real table `t_<table id>`; each column is `c_<column id>`.
**Identifiers are built only from integer ids**, never from names people type;
names live as data in `tables` and `columns`. All DDL is built with
**sea-query 1.0** (re-exported by SeaORM), which quotes identifiers:
`Table::create` / `Table::alter` with typed `ColumnDef`s; unique and key
columns get a unique **expression index** on
`lower(regexp_replace(c_n, '\s', '', 'g'))` (`IndexColumn::Expr`), numbers on
the value; links are `bigint REFERENCES t_<target>(id) ON DELETE RESTRICT`;
"Make Long text" is a metadata change (both are `text`); retyping uses
`ALTER … USING`. Values are always bound parameters. Column types: Text, Long
text, Email, URL, Phone, Single choice → `text`; Multiple choice → `text[]`;
Whole number → `bigint`; Number, Currency, Percent → `numeric`; Yes/No →
`boolean`; Date → `date`; Date & time → `timestamptz` (ms). System columns:
`id bigint identity`, `version`, `created_at/by`, `updated_at/by`. "Required"
is a table rule checked by `records`, not `NOT NULL`, because a column can
become required while old rows are blank.

Why not SeaORM entities for these: entities are compile-time types; runtime
tables have runtime shapes. sea-query is SeaORM's own query layer, so this
stays inside the framework's stack rather than hand-written SQL strings.

## 9. Permissions at every entry point

1. Every handler takes Loco's `auth::JWTWithUser<users::Model>` extractor (no
   anonymous route except sign-in) and loads `Access` once.
2. Each handler calls one `access.require(...)` for its action before doing
   anything: view for reading a table, its Imports tab and Rows to fix (and
   commenting); add / edit for import modes and fixing; change columns for
   "Add as a new column", "Add as an option", "Make Long text"; create tables
   in the module for a new table; edit for downloading a file; importer, owner
   or admin for undo; admin for the app's Imports page. A table I can't view
   is 404, so its existence isn't leaked.
3. Lists are filtered in SQL by rights: destinations offered, search results,
   assignees (only people holding every right the rows need).
4. The worker re-checks the importer's rights when it starts; a lost right
   interrupts the import with why.
5. DTOs carry what the user may do (`can_fix`, `can_download`, `can_undo`,
   offered modes), so the SPA hides what the server would refuse; the server
   still refuses it.
Request tests cover each refusal scenario.

## 10. UI kit and screens

React 19 + Vite from Loco's `clientside` template (react-router, TanStack
Query, `ts-rs` types from the Rust DTOs), plus **Tailwind CSS v4 and
shadcn/ui** components (Button, Card, Table, Tabs, Dialog, Select, Input,
Checkbox, Badge, Tooltip, Popover, Command for search). Screens follow the
prototype: File → Header row → Destination → Columns (or Map and mode) →
Preview → Done; the table view with Rows, Imports and "Rows to fix (n)" tabs
and a record panel (values, history, comments); the app's Imports page; Trash;
Profile (time zone, date order, country).

## 11. Testing

- Every scenario is a test named after it: a Rust module per requirement and
  a function per scenario in snake_case (`choose_a_file::a_workbook_with_one_sheet`).
  Value-table scenarios ("Each Text case" …) are table-driven unit tests over
  every row of the table.
- Request tests use `loco_rs::testing::prelude::request::<App>` with
  `#[serial]` against a throwaway database `fb2_loco_t_<run>` that the test
  script creates and drops; `dangerously_recreate` gives each boot a clean
  schema, runtime tables included.
- Concurrency probes (two imports, import vs. column change, two fixers, crash
  mid-import) call `spreadsheet_import::run` from two tasks on real
  connections.
- Each slice's "Try it" is run in a real browser (Playwright).

## 12. Risks

- The xls format sidecar is hand-rolled BIFF parsing; mitigated by tests that
  write .xls files with each format.
- `ssfmt` is young (0.1); it is used only to render and parse format codes,
  behind `workbook`, so it can be swapped.
- Compile times: Loco + SeaORM is a large dependency tree; one `target/` dir.
