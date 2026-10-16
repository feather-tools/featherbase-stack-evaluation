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

**Connection pool.** The template sets `max_connections: 1` in development
and test. A running import holds one connection for its transaction, one for
its session lock (5.4) and needs a third for autocommit progress writes, so a
pool of 1 hangs. Every environment sets `max_connections` to at least
`3 × num_workers + 10` (request headroom), with `connect_timeout` /
`acquire_timeout` of a few seconds so starvation fails instead of hanging.

**Workers.** `num_workers: 4`. A job waiting for another import into the same
table holds a worker while it waits (5.3), so with 2 workers a third import
into a different table would wait too. Four workers is the simple trade-off
for a single-user-scale app; it is recorded in FRAMEWORK-USAGE.md, and
slice 7 tests the head-of-line case. The README says to run
`cargo loco start --all`, because plain `start` runs neither the worker nor
the scheduler.

**Where code lives.** Loco's doctrine is Rails': domain logic lives on models,
no `services/` folder, thin controllers. The import is domain logic that spans
several tables, so its modules sit under `src/models/` the way Rails keeps
plain Ruby objects in `app/models/`. The two pure modules with no database,
`workbook` and `cell_values`, live in `src/spreadsheet/` instead, since they
are parsers, not models. Controllers parse, call one module function, and
render a DTO from `src/views/`; entities never go on the wire. DTOs derive
`ts-rs` with large integers as `number` (`TS_RS_LARGE_INT=number`) and
decimals sent as strings.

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
FileProblem = NotASpreadsheet | OldExcelFormat | PasswordProtected | TooLarge | TooManyRows(n)
```
Hidden inside: sniffing by content (zip, OLE/CFB, text) rather than the file
extension; calamine's streaming cell reader; the format sidecar; ssfmt; the
`csv` crate; sparse rows with empty rows skipped; the 50 MB and 50,000-row
limits. Accepted: .xlsx and .csv. A CFB file holding an `EncryptedPackage`
stream is a password-protected .xlsx ("This workbook is password-protected.
…"); any other CFB file is old-format Excel and is refused with
"<file name> is in the old Excel format. Open it in Excel, save it as .xlsx,
and upload that." (V9 revised: calamine gives no number formats for .xls, so
this build doesn't read it). The not-a-spreadsheet message says
"Upload an .xlsx or .csv file."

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

Each type file exposes `read` and, where suggesting differs from reading,
`looks_like(cell) -> bool`: Percent *looks like* only an Excel percent cell
and Currency only a currency cell, yet both *read* plain numbers. The type
suggestion owns only the order of the 13 types and the 90 % / quarter rules;
the per-type rules live once, in the type's file. Without this split every
number column would be suggested as Percent.

`normalise_key(text)` lives here once: Unicode lower case (`to_lowercase`)
and removal of an explicit whitespace class (ASCII space, tab, LF, CR, VT,
FF, NBSP U+00A0, U+1680, U+2000–U+200B, U+2028, U+2029, U+202F, U+205F,
U+3000, U+FEFF). To avoid a second implementation in SQL (Postgres `\s` and
collation-dependent `lower()` disagree with Rust on NBSP, U+2000–U+200B and
Turkish İ), each key or unique column `c_<id>` has a hidden companion
`k_<id>` holding `normalise_key` of the value, written by `records::save`
(the only write path), and the unique index is on `k_<id>`. Lookups compare
`k_<id> = ANY($1)` with values normalised in Rust. A test runs every
character of the class and İ through `normalise_key` and checks that two
values differing only by it collide on the index. Links ignore letter case only.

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
RowWrite  = Add(Values) | Update { id, expected_version: Option<i32>, changes: Values } | Remove { id }
SaveResult = Saved { id, version } | Refused(Vec<Problem>)  // table-rule problems
rules(txn, table) -> TableRules             // check without writing (used by the planner)
```
Import (batches of 1,000), Fix a row, group fixes and Fill all all go through
`save`. It checks required, key/unique (normalised: lower case, all spaces
removed), and link targets; bumps `version`; writes a history entry (who,
when, old → new, and a note such as "rounded"); and returns the key, unique
and linked values it touched. After the caller's transaction commits, those
are passed to `rows_to_fix::recheck` in a transaction of its own (`SKIP
LOCKED`), so waiting rows that hold the same value show "Fits now" without a
request ever holding row-to-fix locks across a record write (section 6.1).
`RowWrite::Remove { id }` deletes a record (undo) through the same path, with
history. The unique index in the database is the final guard (section 5.3).

### 2.5 `table_design`: modules, tables, columns, trash
```rust
create_table(txn, me, module, name, columns, display, key) -> TableDef
add_column / make_long_text / add_option / change_rules
trash(txn, me, table) / restore(txn, me, table)
TableDef::load(db, id)                       // columns, rules, design_version
```
The only module that issues DDL (section 8). Every design change (and undo)
takes the table's advisory lock **shared** with
`pg_try_advisory_xact_lock_shared`; it conflicts only with a running import,
which holds it exclusively, and then the change is refused with "An import
into <table> is running; try again in a moment." Two people changing columns
at once are serialised by the `tables` row (`SELECT … FOR UPDATE`), not by the
advisory lock, so neither sees that false message. Every change bumps
`tables.design_version`.

### 2.5a `destination`, `links`
`destination::candidates` ranks the tables I can add to or edit for a file
(matching column names ignoring case and spaces, then Levenshtein distance
of names, then the module I started from, then name). `links::for_columns`
loads one `LinkIndex` per Link column from that column's own target and
only the values the file names (review item 15); a value matches the key,
then the display column, ignoring letter case, never the record id.

### 2.6 `rows_to_fix`
```rust
list(db, me, table, filter) / edit(db, me, row, cell edits, expected_version)
save(db, me, row) / group_fix(db, me, table, fix, rows) / discard / assign / comment
assignees(db, table, rows) / export(db, me, table, filter) -> Bytes (.xlsx)
recheck(db, table, touched values)           // own transaction, SKIP LOCKED
```
A row stores original cells (by file column), current cells (by table column:
the text, its typed value when it fits, and the file's text), its intended
action and matched record, ordered problems (with their column), status,
assignee, `version`. Cells that fit are never re-parsed; edited or misfit
cells are read again with the import's choices for that column. Text is
escaped so a NUL can be stored in jsonb (item 17). The table is
`rows_to_fix` (Loco's helper pluralises; the migration renames it).

A fix keeps the edit in its own short transaction first, then checks and
saves in a second one that takes the table's advisory lock shared with a
3 s lock timeout, so a running import answers "An import into <table> is
running; try again in a moment." and the edit stays (V10). Each edit re-reads the cell with `cell_values::read` and the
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

Accepted: **.xlsx and .csv**. Old-format .xls is refused (V9 revised, see
2.1), because calamine gives no number formats for it and a hand-written BIFF8
reader would not be as reliable as the .xlsx path.

**Library: calamine 0.36** (the standard Rust spreadsheet reader) for values:
typed numbers, booleans, error cells (`#N/A` → `Error`), formulas beside
their cached values (a formula cell whose value is empty or missing is
`FormulaWithoutValue`, "has no saved value"), sheet visibility
(`sheets_metadata` → Hidden), date cells rounded to the millisecond
(`to_ymd_hms_milli`: 09:14:59.9999 → 09:15:00.000, checked in the spike), and
the 1904 date flag (passed on to ssfmt). Cells are read as a **stream** with
`worksheet_cells_reader` / `next_cell_with_formula` into **sparse rows**
(`Empty` dropped), stopping at the 50,001st filled row, never through the
dense `worksheet_range`: a sheet formatted down to row 1,048,576 would
otherwise allocate hundreds of MB before the empty-row rule runs.

Password detection and .xls refusal are a content sniff: the CFB signature
(`D0 CF 11 E0 A1 B1 1A E1`) and, via the `cfb` crate (already a calamine
dependency), whether it holds an `EncryptedPackage` stream.

**The gap: calamine does not expose number formats.** It reduces each cell's
format to date / duration / other, which loses percent, currency, decimal
places and `00000`. The spec needs all four. So a small **format sidecar**,
hand-rolled, maps each cell to its Excel format code: read `xl/styles.xml`
(`numFmts`, `cellXfs`) and stream the sheet XML for each `<c r= s=>`, with
`zip` and `quick-xml` (calamine's own dependencies, same versions). Spiked:
`0.0%`, `0.00%`, `[$₹-4009]#,##0.00`, `"$"#,##0.00`, `00000`,
`dd/mm/yyyy hh:mm` all came back correctly. It is written defensively:
- a `<c>` with no `r` takes the next column in its row (as Excel does), and a
  `<row>` with no `r` the next row; a missing `s` means xf 0;
- its positions are checked against calamine's; on any disagreement the
  sheet falls back to General formats for the cells concerned, with a log
  line, so values stay right and no format is misattributed;
- tested with a workbook whose cells have no `r`, made by editing the zip.

**Format codes → meaning and display: `ssfmt`** (an ECMA-376 number-format
engine, tested against SheetJS SSF). It renders "the text Excel shows"
(`42` with `00000` → "00042"; spiked) and its public AST gives percent,
decimals, thousands and the currency (`LocaleCode`, literal); a small mapping
turns that into ₹ / Rs / $ / € / £ / ¥, and date tokens into day/month order
and time precision.

**CSV: the `csv` crate**, UTF-8, every value `Held::Text`, format General.

**Numbers.** A number cell is the held f64 rounded to 15 significant digits
(`{:.14e}` → `BigDecimal`, scale normalised so "has decimals" and currency
decimals count right), stored as Postgres `numeric`, so 0.1+0.2 → 0.3 and
1.23E-16 survive. Text numbers (CSV, text cells, typed fixes) are parsed from
the text straight to `BigDecimal`, never through f64. **Phones**: the
`phonenumber` crate (libphonenumber port) decides "valid for the country" and
the international layout; the fallback layout in the spec is ours.
**Email**: Loco's `validator` (`ValidateEmail`). **Times** with no zone are
read in the chosen time zone with `chrono-tz`; a local time inside a DST gap
reads as the instant just after the gap, and an ambiguous one as the earlier.

**NUL characters.** Postgres `text` and `jsonb` cannot hold `\0`. A value
holding one doesn't fit ("has a character that can't be stored"), and where it
must still be kept (a row to fix's original and current cells, history jsonb)
it is escaped on write and unescaped on export and display, so the row is
stored rather than interrupting the import. Tested with a CSV holding a NUL.

**Test files are generated by the tests**: xlsx with `rust_xlsxwriter`
(formats, formulas with results, error results, hidden sheets); a formula
saved without a value and cells without `r` by editing the written zip; a
password-protected workbook as a CFB file with an `EncryptedPackage` stream;
an old .xls as a CFB file without one.

**Parsed sheets in memory.** Every review call needs the parsed sheet, so it
is kept in an LRU of `Arc<Sheet>` held in `ctx.shared_store`, capped by entry
count and by estimated bytes, with a TTL of a few minutes. Not `ctx.cache`:
Loco's in-memory cache stores serialised strings and caps entries, not bytes,
so each review would serialise tens of MB. Parsing and planning run in
`spawn_blocking` so a two-second parse doesn't stall a Tokio worker. The
worker always re-reads the stored file, since the LRU is per process.

## 5. Running an import

### 5.1 Request or job
Upload (`POST /api/uploads`, multipart) stores the file and returns sheets and
the first rows. Review and preview are synchronous requests: they compute but
never write (pure reads, so "I cancel" leaves sequences untouched), and only
the person who uploaded the file may use it (404 otherwise). Pressing Import
(`POST /api/imports`) checks rights and the refusals the spec allows (a mapped
column gone, the table removed, a right lost, an update over 1,000 rows whose
typed number doesn't equal the previewed update count), then in one short
transaction inserts the `imports` line (status **queued**) with its
`import_columns` and the **row numbers the preview sent to Rows to fix**
(V10), and copies the upload to the import's storage key. **Only after that
transaction commits** does it call `ImportWorker::perform_later(import_id)`.
In tests `ForegroundBlocking` runs the job inside that request on another
connection, which must see the committed line; in production the same order
means a job never starts on a line that doesn't exist. If enqueue fails after
commit, the line stays Queued with `claimed_at` empty and the start request
returns the error; Run again is offered (5.4). Every import, small or 50,000
rows, runs as a job, so there is one path.

### 5.2 Progress
The SPA polls `GET /api/imports/:id` (TanStack Query `refetchInterval`) until
the status is terminal and `can_run_again` agrees with it. The worker writes
`import_progress` after each batch of 1,000 rows on its own autocommit
connection, so it is visible while the import's transaction is still open:
"12,000 of 50,000 imported". Polling also makes "close the browser" a
non-event: the job doesn't belong to a request.

The review screen fetches with `useQuery` keyed on the full choices, with
`placeholderData: keepPreviousData`; Import is disabled while the data is a
placeholder or a fetch is running, so the counts and row numbers sent at
start are exactly those on screen.

### 5.3 The run, in order
The run keeps the destination locked exclusively only while it writes:
1. **Claim.** On a dedicated connection, take a **session** advisory lock
   `(IMPORT, import_id)` and keep it until after the final status write
   (proof of life, 5.4). Then, autocommit, `UPDATE imports SET claimed_at =
   now() WHERE id = $1 AND status = 'queued'`.
2. **Parse** the stored file (outside any transaction, in `spawn_blocking`).
3. **Begin** the import transaction, with `lock_timeout` unset for the
   advisory waits. Take advisory locks in the global order (section 6.1): the
   destination `(TABLE, id)` exclusive, or for a new table
   `(NEW_TABLE_NAME, hash(module, normalised name))` exclusive, plus every
   link-target table `(TABLE, id)` shared. A second import of the same table
   waits here and stays **Queued**. Once the locks are held, autocommit:
   status `importing` where status = `queued`.
4. **Re-check** the importer's rights, the destination, the mapped columns;
   a new table whose name is now taken stops as Interrupted with "Purchasing
   already has a table called Suppliers." (the unique index on table names
   backs this up).
5. **Plan** (reads only) against the current table: every row's outcome,
   decided over the whole file before any batch is written, so a key repeated
   across batches is caught.
6. **DDL** (create the table, add columns), with `SET LOCAL lock_timeout =
   '30s'` and one retry, so the ACCESS EXCLUSIVE lock an `ALTER TABLE` needs
   is taken late and can't sit in the lock queue blocking readers for long.
7. **Batches** of 1,000 through `records::save`, writing `added_records`,
   history and `rows_to_fix` in the same transaction; progress after each.
8. **Finish**: `UPDATE imports SET status = 'done', counts … WHERE id = $1 AND
   status = 'importing'`, inside the transaction; commit; then release the
   session lock.
9. **After commit**, in its own transaction, recheck the table's other waiting
   rows touched by the import (`rows_to_fix::recheck`, `SKIP LOCKED`; a row
   skipped because someone is fixing it is rechecked when next listed).

Any error, a forced failure (a `settings.imports.fail_after_row` config value
used by the test), or a crash rolls the transaction back: no table, column,
row, row to fix or added record exists. On error the worker, still holding
its session lock, writes Interrupted with why
(`… WHERE status IN ('queued','importing')`), ready for Run again. A row is
never half-saved because its record, history entry and added-record mark are
written inside that one transaction, and a row that fails a rule is written
only as a row to fix.

A batch insert that hits the unique index (a person typed the same key into
the table during the import) rolls back to a savepoint and re-saves that batch
row by row, so the offending row goes to Rows to fix with "already exists" and
the rest go in.

### 5.4 One liveness rule, for every reader of a line
`imports::line_status(db, line)` is the only function that turns a stored
line into what people see; the status endpoint, the table's Imports tab and
the app's Imports page all call it. For a line whose status is `queued` or
`importing` **and** whose `claimed_at` is set, it tries
`pg_try_advisory_lock(IMPORT, id)`: if it gets the lock, nobody is running
the import (a crashed process's session lock went with its connection), so it
releases the lock at once and writes Interrupted with "The server stopped
during the import. Nothing was saved." (V10), conditionally
(`WHERE status IN ('queued','importing')`), so a worker's real reason is never
overwritten. A line not yet claimed is just waiting in the queue. This doesn't
read `pg_loco_queue`, so it has no dequeue race, isn't fooled by a job marked
`failed` after a panic or by a stale `processing` row from an earlier run, and
works in tests where that table doesn't exist.

**Run again** is a conditional transition: `UPDATE imports SET status =
'queued', claimed_at = NULL, stopped_because = NULL WHERE id = $1 AND status
= 'interrupted' RETURNING id`, enqueueing only if a row comes back, so a
double click makes one job. Mapped columns are checked synchronously first,
so "Notes no longer exists in Products; start a new import." shows at once.

### 5.5 50,000 rows
Parsing about 1–2 s, planning in memory, writes as multi-row INSERTs of 1,000
rows (sea-query, bound values). One transaction of 50,000 rows is well within
Postgres' comfort. The 50,000 limit counts filled rows only.

## 6. Versions and concurrency

### 6.1 One lock order, everywhere
1. Advisory locks, in ascending `(namespace, id)` (two-key form, so import,
   table and new-name locks can't collide): `IMPORT` < `TABLE` <
   `NEW_TABLE_NAME`. An import takes its destination exclusive and each
   link-target table shared; design changes and undo take theirs shared, with
   try.
2. The `tables` metadata row.
3. The `imports` row.
4. The row to fix.
5. The record.

Request transactions set `lock_timeout = '3s'` and
`idle_in_transaction_session_timeout`; a lock timeout on a table an import
holds is answered with "An import into <table> is running; try again in a
moment." No request waits indefinitely on a running import.

### 6.2 Cases
- **Records** carry `version`. An update from a fix compares the version it
  read (`WHERE id = $1 AND version = $2`); 0 rows updated means someone else
  saved first.
- **Rows to fix** carry `version` too: "Asha changed this row while you were
  editing it. Your change wasn't saved." and the row as it is now.
- **Fixing while an import runs** (V10): allowed. The fix's save waits up to
  the 3 s lock timeout (it can block on the import's uncommitted insert of the
  same key); then it answers "An import into <table> is running; try again in
  a moment." and the edit stays in the row (the cell edit is saved before the
  record save is tried).
- **Table changed after the preview** (V6): the job re-plans against the
  current table. The line stores the preview's to-fix row numbers; "N more
  rows went to Rows to fix because the table changed after the preview"
  counts rows now going to Rows to fix that are not in that set (V10). Start
  refuses only a mapped column gone, a removed table, or a lost right ("Notes
  no longer exists in Products; start a new import.").
- **Two imports into one table**: serialised by the table lock (Queued).
  **Import vs. column change or undo**: refused while an import holds the lock.
  **Typed saves during an import**: allowed; the unique index and the
  savepoint fallback keep keys unique.
- **Two people fixing at once**: row versions; group fixes lock the rows they
  touch (`SELECT … FOR UPDATE`) and skip rows changed since they were listed.
- **Undo vs. links**: link columns are `ON DELETE RESTRICT`; undo first counts
  linking rows across every table, trashed ones included, and refuses with
  "<n> rows of <table> link to rows this import added."; an FK violation
  (`23503`) is mapped to the same refusal, recounted.
- **Undo vs. fixes**: undo locks the `imports` row `FOR UPDATE`, then its open
  rows to fix, then reads `added_records`; a fix locks the `imports` row
  `FOR SHARE` first and is refused when the import is undone. Removals go
  through `records` (`RowWrite::Remove`) so they write history.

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
columns get a hidden `k_<id>` text column holding the Rust-normalised value
and a unique index on it (section 2.2), numbers a unique index on the value; links are `bigint REFERENCES t_<target>(id) ON DELETE RESTRICT`;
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
5. DTOs carry what the user may do (`can_save` per row: Add for a row to be
   added, Edit for an update; `can_fix`, `can_download`, `can_undo`, offered
   modes). They are computed by the same `access` functions the handlers
   enforce, never re-derived, so the SPA hides exactly what the server would
   refuse; the server still refuses it.
6. Uploads belong to the person who uploaded them: review and start answer
   404 for anyone else's upload.
7. Downloads (original file, export) are fetched with the bearer header and
   saved from a blob; the token never goes in a URL.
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
- One integration-test binary. Request tests use
  `loco_rs::testing::prelude::request::<App>` with `#[serial]`, for scenarios
  that are about HTTP (rights, refusals, uploads, status). Value-table and
  planner scenarios are module tests: pure ones need no database; the rest
  share one migrated database and clean up through `Hooks::truncate`, which
  also drops every `t_*` table. Not `dangerously_recreate` (it re-runs every
  migration on every boot, minutes over the suite) and not
  `request_with_create_db` (it names databases `_loco_test_*`).
- The database is `fb2_loco_t_<run>`, created by the test script and dropped
  at the end with a retry.
- Concurrency probes (two imports, import vs. column change, two fixers, crash
  mid-import) call `spreadsheet_import::run` from two tasks on real
  connections.
- Each slice's "Try it" is run in a real browser (Playwright).

## 12. Risks

- The xlsx format sidecar re-reads the sheet XML; it is checked against
  calamine's positions and falls back to General rather than misattribute.
- `ssfmt` is young (0.1); it is used only to render and parse format codes,
  behind `workbook`, so it can be swapped.
- Compile times: Loco + SeaORM is a large dependency tree; one `target/` dir.
