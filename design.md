# Design: Import from Excel or CSV, on AdonisJS 7

Phase 1 design, written before any product code. The spec in
`openspec/changes/import-excel-or-csv/` is the authority on behaviour; this file
says how it is built. Framework choices, with alternatives and anything
hand-rolled, are in `FRAMEWORK-USAGE.md`. Open questions are in
`docs/spec-questions.md`.

## 1. Shape of the app

- **AdonisJS 7** (official Inertia + React starter kit): Lucid on PostgreSQL 17,
  VineJS, `@adonisjs/auth` (session guard), Bouncer, Drive, `@adonisjs/queue`
  (database adapter), Japa (unit, functional and browser suites).
- **Two processes:** the web server (`node ace serve`) and the queue worker
  (`node ace queue:work`). Imports run in the worker; the browser only starts them
  and watches them.
- **UI:** Inertia 3 pages in React 19, built from shadcn/ui components on
  Tailwind CSS 4.
- **Two kinds of tables in Postgres:**
  - the app's own tables in `public`, made by Lucid migrations;
  - the tables people create, in a separate schema, `data`, made at runtime and
    named `data.t_<table id>` with columns `c_<column id>`.

## 2. Module map

Each module below is deep: callers learn a small interface, and the steps,
rules and SQL stay inside. Arrows show who calls whom.

```
 HTTP controllers (thin: validate with VineJS, authorize with Bouncer, call one module, render)
   │
   ├── Importer ──────────────┬── Workbook          (parse a file into sheets of cells)
   │     (upload, review,     ├── Values            (suggest a type, decide a column's reading, read a cell)
   │      start, run)         ├── RecordStore       (the one row-save path: check and save rows)
   │                          ├── TableCatalog      (create tables and columns at runtime)
   │                          └── RowsToFix.hold    (put rows that don't fit into the table's Rows to fix)
   ├── ImportHistory  (list, undo warning, undo, download, run again)
   ├── RowsToFix      (list, edit, group fix, discard, assign, comment, export)
   │                          └── RecordStore, Values, TableCatalog
   ├── TableCatalog   (modules, tables, columns, trash; also used by the table view)
   └── Access         (Bouncer policies: the only place rights are decided)
 Worker:  ImportJob ──► Importer.run(importId)
 Shared with the browser: shared/display.ts (how a stored value is shown), shared/messages.ts (exact wording)
```

### 2.1 Values: reading cell values (`app/values/`)

**What it hides:** every rule in `tables/reading-cell-values` and the type
suggestion table: one reader per column type, Excel's 15 significant digits,
serial dates to the millisecond, percent and currency formats, text dates, phone
tidying, link matching, choice spellings, trimming, and the wording of every
reason.

**Interface (three functions and the cell shape):**

```ts
/** A cell as a file or a person gave it. Excel dates are numbers with a date format. */
type SourceCell =
  | { kind: 'blank' }
  | { kind: 'text'; text: string }                 // CSV values, Excel string cells, values typed in Rows to fix
  | { kind: 'number'; value: number; format: string; shown: string } // held value, number format, the text Excel shows
  | { kind: 'boolean'; value: boolean }            // Excel TRUE/FALSE
  | { kind: 'error'; shown: string }               // #N/A, #DIV/0! …
  | { kind: 'no-saved-value' }                     // a formula saved without a value

/** For a new column: which type to suggest, and why ("6 different values"). */
suggestType(cells: SourceCell[]): { type: ColumnType; why: string; longText: boolean }

/** How one column reads its cells: the defaults chosen for me, each shown and overridable. */
decideReading(cells: SourceCell[], column: ColumnShape, me: PersonSettings,
              overrides: ReadingOverrides): ColumnReading
//   ColumnReading = { decimalPlaces, currency, dateOrder, timeZone, phoneCountry,
//                     percentReading, keepAsWritten, mergedSpellings, notes: Note[] }
//   Notes are what the review prints: "2 decimal places, as most cells show",
//   "Times read as India Standard Time", "https:// added to 14 links", each with its override.

/** Read one cell into one column. Pure, except links, which use a prepared index. */
readCell(cell: SourceCell, column: ColumnShape, reading: ColumnReading, links?: LinkIndex): CellRead
//   CellRead = { fits: true; value: StoredValue; tidied?: TidyKind }
//            | { fits: false; reason: Reason }       // Reason is a code plus its parameters
```

`describeProblem(columnName, cell, reason)` in `shared/messages.ts` turns a
reason into the exact text, `Rating: “n/a” isn't a whole number`, or
`Supplier name: is blank` when the cell is blank. Every message in the spec is
written once, there.

Inside, one reader per type sits behind `readCell` (the internal seam its unit
tests use): `text`, `long_text`, `whole_number`, `number`, `currency`, `percent`,
`date`, `date_time`, `yes_no`, `single_choice`, `multiple_choice`, `email`, `url`,
`phone`, `link`. Each reader exports `read` and `fits` (the fit test used by
`suggestType`), so the suggestion and the import can never disagree on what
fits.

**Number rules (the traps of the earlier builds):**
- A stored number is an exact decimal string, never a JavaScript float:
  - a number cell is cut to 15 significant digits (`value.toPrecision(15)`, with
    trailing zeros dropped), so 0.30000000000000004 becomes 0.3;
  - a text cell keeps exactly the digits it spells, so "1e-400" is kept, not 0.
- Postgres columns are `numeric`, which holds both exactly. `decimal.js` does the
  decimal checks (decimal places, "has decimals", rounding half away from zero
  for "Round all").
- Whole number: "3.5" as text has decimals, so it doesn't fit; it is never
  rounded.

**Date rules:**
- A serial date becomes milliseconds since 1970: (serial − 25569) × 86,400,000,
  rounded to the millisecond, with the 1900 leap-year bug and the 1904 date
  system handled. So 09:14:59.9999 becomes 09:15:00.000, and 14 June 2024
  09:45:07.250 keeps its .250 whatever the format shows.
- A date and time is wall-clock time, turned into an instant in the column's
  time zone with Luxon.
- SheetJS's own date parser rounds to the second, so it is not used for this.

### 2.2 Workbook: parsing a file (`app/imports/workbook.ts`)

**What it hides:** SheetJS options, format sniffing, sheet visibility, the BOM,
sparse rows, and the mapping from SheetJS cells to `SourceCell`.

```ts
openWorkbook(bytes: Buffer, fileName: string): Workbook
//   throws NotASpreadsheet | PasswordProtected (each carries its exact message)
Workbook = {
  format: 'xlsx' | 'xls' | 'csv'
  sheets: { name: string; hidden: boolean; dataRows: number }[]
  defaultSheet: string                 // first visible sheet with data under a header
  rows(sheet: string): SheetRow[]      // SheetRow = { rowNumber: number; cells: SourceCell[] }, empty rows included
}
```

Parsing:
1. **Sniff the bytes**, not the name:
   - `PK` (zip) is .xlsx;
   - `D0 CF 11 E0` (compound file) is .xls, or a password-protected workbook
     (SheetJS throws "File is password-protected", which is mapped to the
     spec's message);
   - otherwise the file is CSV only when its name ends in `.csv` and the bytes
     decode as UTF-8.
   - Anything else gets "This file isn't a spreadsheet. Upload an .xlsx, .xls or
     .csv file."
   - The probe showed SheetJS reads a JPEG as a one-cell sheet, so sniffing
     can't be left to it.
2. **xlsx and xls:** `XLSX.read(bytes, { dense: true, cellNF: true, cellFormula: true, sheetStubs: true })`.
   - `sheetStubs` is required: without it a formula saved with no value is
     dropped, which would silently blank it.
   - Mapping from SheetJS cells:
     - `t:'n'` becomes `number` (held `v`, format `z`, shown `w`);
     - `t:'s'` becomes `text`;
     - `t:'b'` becomes `boolean`;
     - `t:'e'` becomes `error`;
     - `t:'z'` with a formula becomes `no-saved-value`;
     - `t:'z'` without one becomes `blank`.
3. **CSV:** decoded with `TextDecoder('utf-8', { fatal: true })`, which drops the
   BOM, then `XLSX.read(text, { type: 'string', raw: true })`, so every value
   stays text ("00042" stays "00042").
4. **Sheets:** hidden and very hidden sheets come from `Workbook.Sheets[i].Hidden`.

The workbook is parsed in memory: a 50,000 × 8 sheet takes about 0.7 s and
190 MB (measured in the probe).

### 2.3 Importer: the import pipeline (`app/imports/importer.ts`)

**What it hides:** parse, then header, then destination, then map, then check,
then preview, then apply. Callers never see these steps. The review screen and
the real import run the same code. The preview is a pure read, and apply is
that same computation followed by saving.

```ts
class Importer {
  /** Keep the uploaded file in Drive under pending/<user>/<uuid>; nothing in the database. */
  upload(me: Actor, file: MultipartFile): Promise<{ uploadId: string; fileName: string }>

  /** Everything every wizard step shows, computed from the file and my choices so far. */
  review(me: Actor, draft: ImportDraft): Promise<Review>

  /** Re-review; refuse if anything blocks; create the Import and Import columns,
   *  move the file to imports/<id>/, dispatch the job. Returns at once. */
  start(me: Actor, draft: ImportDraft, confirmations: { updates?: number }): Promise<ImportId>

  /** Called only by ImportJob in the worker. */
  run(importId: ImportId): Promise<void>
}
```

- **`ImportDraft` holds only what I chose:** the upload id, the sheet, the
  header row or "no header", the destination, per-file-column overrides
  (action, name, type, required, unique, key, link, decimal places, currency,
  date order, time zone, phone country, percent reading, kept-as-written), the
  mode, the match column, the module I started from, and my browser's time zone
  and locale.
- **Defaults are filled in by `review`, not stored**, so each one is shown with
  its reason and dropping an override brings the default back. The rule "every
  default shown and overridable" lives in one place.
- **`Review`** is one object, and each wizard step renders a slice of it:
  - sheets (with "hidden"), the first 10 rows, the header guess;
  - the destination choice and ranked candidates, and the name check
    ("Purchasing already has a table called Suppliers.");
  - per column: type and why, samples, "all 40 fit" / "2 of 40 don't fit" with
    the rows, notes with their override actions, and "2 blank in a required
    column";
  - the modes offered (after permissions) and the match column;
  - the preview: counts, grouped reasons, rows left out, the undo warning, the
    button label;
  - `blockers` (for example, the 50,001-row limit).
- **Review requests are stateless.** The browser sends the whole draft each
  time, cancels the previous request (Inertia `useHttp().cancel()`), and renders
  only the latest response. That removes the lost-first-click race the earlier
  Adonis build had.
- **Parsing cost:** the parsed workbook of an upload is cached in the web process
  (`@adonisjs/cache`, memory store), so a changed choice doesn't re-parse the
  file. The cache is only an optimization: a miss re-parses.

Inside `run` (internal steps):
1. Mark the run as started, and take the table's import lock (§5).
2. Load the file from Drive, and rebuild the plan from the stored Import
   columns.
3. Create the table and columns, or add columns, via `TableCatalog`.
4. Read the cells with `Values`.
5. Save the rows with `RecordStore.save`, in batches of 1,000.
6. Hold the rows that don't fit with `RowsToFix.hold`.
7. Write the counts and status `done`.
8. Commit.

### 2.4 RecordStore: the one row-save path (`app/records/record_store.ts`)

**What it hides:** the table's own rules and how a row is written:
- required;
- unique and key: within the batch ("is also in row 3") and against the table
  ("already exists"), compared ignoring letter case and spaces;
- matching for updates ("matches no row in Products", "Code: is blank");
- in an update, a blank cell keeps the stored value;
- "unchanged" detection;
- version numbers, history rows, Added record rows;
- batching;
- turning a unique-index violation into "already exists".

Import (50,000 rows) and Rows to fix (one row, or a group) call the same two
methods.

```ts
class RecordStore {
  /** A table that exists, or a planned new table (no rows yet), inside a transaction. */
  static for(table: TableShape, trx: TransactionClientContract): RecordStore

  /** Decide each row's outcome without writing anything. Used by the preview. */
  check(rows: RowWrite[]): Promise<RowOutcome[]>

  /** Same decision, then write the rows that fit. */
  save(rows: RowWrite[], by: User, context: { importId?: number; note?: string }): Promise<RowOutcome[]>
}
RowWrite   = { ref: number; action: 'add' | 'update' | 'add-or-update'; matchOn?: ColumnId;
               cells: Map<ColumnId, CellRead> }          // already read by Values
RowOutcome = { ref; result: 'added' | 'updated' | 'unchanged'; recordId }
           | { ref; result: 'problems'; problems: Problem[]; action: 'add' | 'update'; matchedRecordId?: number }
```

- A row's problems are its cell problems (from `Values`) plus its rule
  problems, in table column order. That is how "A row with two bad cells"
  counts once, with "Rating: “n/a” isn't a whole number; Supplier name: is
  blank".
- `check` only reads, so the preview never touches a sequence. That keeps the
  "I cancel" promise: the table's next record id is the one it would have had
  without the preview.

### 2.5 TableCatalog: modules, tables, columns, trash (`app/tables/`)

**What it hides:** metadata rows, physical names, DDL, index choices and schema
versions.

```ts
TableCatalog.createTable(trx, { module, name, columns: ColumnSpec[], owner }): Promise<DataTable>
TableCatalog.addColumn(trx, table, spec: ColumnSpec): Promise<DataColumn>
TableCatalog.changeColumn(trx, table, column, change: { addOption: string } | { type: 'long_text' })
TableCatalog.holdForImport(trx, table): Promise<TableShape>  // share lock + current columns
TableCatalog.trash(table, by) / restore(table, by)
TableCatalog.shape(table): Promise<TableShape>                // columns, key, display, physical names
```

### 2.6 RowsToFix (`app/rows_to_fix/`)

```ts
RowsToFix.hold(trx, imp, outcomes: RowOutcome[], rows: SheetRow[]): Promise<number>   // used by Importer.run
RowsToFix.list(me, table, filters: { importIds?, problem?, assignee?, status? }, page): Promise<RowsToFixPage>
RowsToFix.edit(me, rowId, cells: Record<ColumnId, string>, expectedVersion: number): Promise<RowToFixView>
RowsToFix.groupFix(me, table, fix: GroupFix, selection: RowId[] | 'all'): Promise<GroupFixResult>
RowsToFix.discard(me, rowIds, reason) / assign(me, rowIds, assignee) / comment(me, rowId, body)
RowsToFix.export(me, table, filters): Promise<Buffer>   // .xlsx, column layout per the spec
```

- **Saving a fixed row:** a waiting row keeps `SourceCell`s:
  - original cells by file column;
  - current cells by table column.
  
  An edit replaces a current cell with `{ kind: 'text' }` and rechecks the row
  through `Values.readCell` and `RecordStore`, in one transaction for that row.
  Typed text is read with the import column's reading (see spec question Q6).
  When the row fits, it is saved as the action it remembers.
- **Updates are matched again:** for an update, the match is redone on the
  import's match column at save time.
- **A group fix** is a loop of independent one-row saves, each in its own
  transaction. So a group can't deadlock against an import, and a row is never
  half-saved.
- **Fixes that change a column:** "Add Pune as an option" and "Make Notes Long
  text" first change the column through `TableCatalog.changeColumn`.
- **Rechecks:** `list` rechecks the rows it is about to show, so a stale
  problem is never displayed. For example, row 9's "is also in row 3" becomes
  "already exists" once row 3 has been added.
- **Each import's share** ("4 of 18 left to fix") is counted from the rows'
  statuses.

### 2.7 ImportHistory (`app/imports/import_history.ts`)

```ts
ImportHistory.lines(me, scope: { tableId } | 'all'): Promise<ImportLine[]>
  // file, who, when, counts, status, progress, "Undone by Siraj, 1 Oct 10:42", table name,
  // "table removed", "4 of 18 left to fix", "automations off", and what I may do: download, undo, run again
ImportHistory.undoWarning(me, importId): Promise<string[]>   // "This removes Suppliers and its 40 rows." "Sam changed 3 rows since."
ImportHistory.undo(me, importId): Promise<void>
ImportHistory.runAgain(me, importId): Promise<void>
ImportHistory.download(me, importId): Promise<{ stream; fileName; contentType }>
```

### 2.8 Access: permissions (`app/policies/`, `app/access/`)

Bouncer policies are the only place a right is decided:
- `TablePolicy`: view, addRecords, editRecords, changeColumns, own;
- `ModulePolicy`: createTables;
- `ImportPolicy`: viewAll, undo, download, runAgain;
- `RowToFixPolicy`: fix, discard, assign, comment, beAssigned.

Each policy reads one cached `Rights` value per user and table (§8).

### 2.9 Browser side (`inertia/`)

- **Import wizard:** `pages/imports/new.tsx`. One page with steps (File, Header
  row, Destination, Columns or Map and mode, Preview), driven by the server's
  `Review`. The page holds only the draft.
- **Import progress and summary:** `pages/imports/show.tsx`, kept current with
  `usePoll` (a partial reload of the `import` prop every second while it runs).
- **Table view:** `pages/tables/show.tsx`, read-only, with the tabs Records,
  Imports and Rows to fix (n).
- **Rows to fix:** `components/rows_to_fix/*` for the list, filters, cell editor,
  group fixes, assign, comments, discard and export.
- **Other pages:** sign-in, profile settings, modules and tables, trash,
  members, and the admin's Imports page.
- **Shared with the server:** `shared/display.ts` formats a stored value for
  display, from decimal places, currency, percent, date order and time zone.
  The review samples, the table view and the export headers use it, so "Shown"
  is computed in one place.

## 3. How files are parsed

SheetJS 0.20.3 (official CDN tarball; the npm `xlsx` 0.18.5 is stale and has
known advisories). It is the only maintained JavaScript reader that handles
.xls as well as .xlsx and CSV. It exposes each cell's held value, number format,
shown text and formula, and it detects encrypted workbooks. Details are in
§2.2.

Checked with a throwaway probe. The workbook was written by **openpyxl**, an
independent writer like the verifier's. The probe confirmed:

| Cell | SheetJS gives | Read as |
|---|---|---|
| 0.125, format `0.0%` / `0.00%` / `0%` | `n`, 0.125, z, w "12.5%" / "12.50%" / "13%" | Percent 12.5, decimals 1 / 2 / 0 |
| 1234.5, `"₹"#,##0.00` and `[$₹-4009]\ #,##0.00` | z carries ₹ | Currency INR, 2 decimals |
| 50, `[$$-409]#,##0.00` | z carries $ | "is in $, not ₹" |
| 12.345, `0.00` | v 12.345, w "12.35" | stored 12.345, shown 12.35 |
| =0.1+0.2 | v 0.3 (already 15 digits) | 0.3 |
| 1.23E-16 | v 1.23e-16 | kept |
| 42, `00000` | w "00042" | Text "00042" |
| 14 June 2024 09:45:07.250, `dd/mm/yyyy hh:mm` | serial 45457.40633391204, w hides seconds | .250 kept |
| 46082.38541666551 (09:14:59.9999) | serial | 09:15:00.000 |
| a hidden sheet | `Hidden: 1` | listed as "hidden" |
| a formula with no saved value | dropped, unless `sheetStubs`; then `t:'z'` with `f` | doesn't fit, "has no saved value" |
| #N/A | `t:'e'` | doesn't fit, "is an Excel error" |
| .xls of the same workbook | same held values and formats | same as the .xlsx |
| CSV with a BOM | first header broken unless decoded first | decode with TextDecoder, then raw text |
| an encrypted workbook | throws "File is password-protected" | the spec's message |

A NUL character can only arrive through CSV (Excel and openpyxl refuse it in
.xlsx). Postgres text can't hold it; see spec question Q3.

## 4. How a 50,000-row import runs, and how progress is reported

- **Background job.** Pressing Import calls `Importer.start`, which:
  1. re-runs the review and refuses if anything blocks it;
  2. checks the typed confirmation when more than 1,000 rows will be updated
     (on the server, not only in the browser);
  3. inserts the Import (status `importing`, total rows, the preview's counts)
     and its Import columns;
  4. moves the file to `imports/<id>/`;
  5. dispatches `ImportJob` through `@adonisjs/queue` (database adapter, the
     `queue_jobs` table in the same Postgres).
  
  The request returns at once. The browser goes to the import's page.
- **Worker.** `node ace queue:work` runs the job, which calls
  `Importer.run(importId)`. Closing the browser changes nothing, because the
  work never lived in a request. The summary is in the history when it
  finishes ("Closing the browser").
- **Progress.**
  - After each batch of 1,000 rows, the runner writes `processed_rows` and
    `progress_note` on the Import row, using a separate autocommit connection
    outside the import's transaction, so the progress is visible while the
    transaction is still open.
  - That update changes no key column, so Postgres takes only a `FOR NO KEY
    UPDATE` row lock. It doesn't conflict with the `KEY SHARE` locks the import
    transaction's foreign keys take on the same row.
  - The import page polls every second (`usePoll`) and shows "<n> of 50,000
    imported".
  - Transmit (server-sent events) was rejected: the worker is a separate
    process, and Transmit needs Redis or MQTT to broadcast across processes.
- **Speed.**
  - Rows are read in memory; there are about 0.7 s of parsing for 50,000 rows.
  - Existing keys and unique values are loaded once into sets.
  - Links are resolved with one query per batch.
  - Writes are multi-row `INSERT … RETURNING id` and `UPDATE … FROM (VALUES …)`,
    1,000 rows each, with history and Added record rows in the same batch.
- **Limit.** A sheet with 50,001 data rows is refused at review time, with "This
  sheet has 50,001 rows; the limit is 50,000 per import.", and Import is
  disabled. Rows are never cut silently.

## 5. Transactions: why nothing is half-done

- **One import, one transaction.** Everything happens in one Lucid
  `db.transaction`:
  - creating the table (`CREATE TABLE`), adding columns (`ALTER TABLE … ADD
    COLUMN`) and their metadata rows;
  - every insert and update, with its history rows and Added record rows;
  - every Row to fix;
  - the final counts and the status `done`.
  
  Postgres DDL is transactional, so if anything throws, or the process dies,
  Postgres rolls all of it back. No table, column, record or row to fix
  survives ("An interrupted import"). The probe confirmed that both a thrown
  error and a `SIGKILL`ed worker leave nothing inside the transaction.
- **Marking it Interrupted** happens outside that transaction, on two paths:
  - *A thrown error* (including the test's forced failure): the job has
    `maxRetries: 0`, and its `failed()` hook sets status `interrupted`. The
    probe confirmed `failed()` runs.
  - *A crashed or killed worker*: the probe showed the queue gives `failed()`
    no chance. Its stall recovery re-queues the job once (`maxStalledCount: 1`).
    Each run first does `UPDATE imports SET started_at = now() WHERE id = ? AND
    started_at IS NULL`. If no row comes back, this is a second delivery of a
    run that already started, so the runner marks the import `interrupted` and
    stops. An import is never re-run behind anyone's back.
- **Run again** clears `started_at`, sets `importing`, and dispatches a new job
  with the same stored file and Import columns.
- **The forced failure in tests** is an internal seam: `ImportCheckpoints`, a
  class the runner gets from the IoC container and calls after each batch. The
  test swaps it with `app.container.swap` for one that throws after row 5,000.
  Production binds a no-op.
- **A row is never half-saved:**
  - a record's write, its version bump, its history row and its Added record
    row are written together;
  - a fixed row's save and its status change share one transaction;
  - inside an import, each batch runs in a savepoint. If a unique index rejects
    the batch (someone saved a duplicate between the check and the write), the
    batch is retried row by row in per-row savepoints, and the offending rows go
    to Rows to fix with "already exists";
  - there is no savepoint per row in the normal path, which keeps Postgres
    sub-transactions few.
- **Undo** is one transaction:
  - for a new table: trash the table;
  - for an existing table: delete the added records (from Added record),
    discard the open rows to fix with "import undone", and set `undone`.

## 6. Versions and concurrency

- **Record versions.** Every runtime row has `version` (starts at 1), plus
  `created_by/at` and `updated_by/at`. Each save adds 1 and writes a
  `record_history` row (changes, user, time, note such as "rounded"). An
  unchanged row isn't written and keeps its version. "Sam changed 3 rows since"
  comes from history rows by people other than the importer after the import.
- **A table changed after the preview:**
  - `start` stores the preview's counts on the Import.
  - `run` never trusts the preview. Under the import lock it reloads the table's
    current columns and rows and checks every row again.
  - Rows that fit at preview but not now go to Rows to fix, and the summary
    says "2 more rows went to Rows to fix because the table changed after the
    preview" (the number is the difference, shown only when positive).
  - The same reload catches a record added or changed since the preview.
- **Column changes during an import.** The import transaction holds a `FOR SHARE`
  lock on the table's metadata row, and every column change takes `FOR UPDATE`
  on it. So no column changes while an import runs; a column change waits for
  the import to finish, and the import sees one schema from start to end.
- **Two people importing into the same table:**
  - The runner takes a per-table transaction lock: `pg_try_advisory_xact_lock(<imports>, table id)`.
    It is released automatically on commit, rollback or crash.
  - Until the runner gets the lock, it retries every second, and the progress
    note says "Waiting for another import into Products to finish".
  - Imports into one table therefore run one after another. That makes "already
    exists" and "is also in row n" deterministic, and rules out deadlocks
    between two large imports updating overlapping records.
  - Imports into different tables run in parallel (worker concurrency 2).
- **Importing while someone fixes rows:**
  - A fix doesn't take the import lock; it is a one-row transaction.
  - If a fix inserts a key the import is about to insert, the unique index
    decides: the import's batch falls back to per-row savepoints, and that row
    goes to Rows to fix with "already exists".
  - Locks are always taken in the order Import, then Row to fix, then record.
    Undo, fix and run all follow it, so they can't deadlock each other.
- **Two people fixing the same row:**
  - Each row to fix has a `version`. An edit sends the version it was made
    from, and the save takes the row `FOR UPDATE` and compares.
  - On a mismatch nothing is saved, and the person sees the row as it now is,
    with a notice. The notice's wording is not in the spec; it is proposed in
    Q14.
  - Fixing a row of an import that has just been undone is refused, because
    the row is already discarded.
- **Two people starting the same import twice** (a double click): `start`
  dispatches with the queue's `.dedup({ id: 'import:<id>' })`, and the
  `started_at` guard above stops a second run.
- **Record ids:**
  - The preview never inserts, so it never uses ids.
  - An interrupted import does use sequence values (Postgres sequences aren't
    transactional), so ids skip after one. The spec only promises
    the no-gap rule for a cancelled preview.

## 7. Where original files are stored

- **Drive**, `fs` disk at `storage/` (gitignored), with `serveFiles: false`.
  Files are only served through a controller, after the policy check.
  `DRIVE_DISK` can switch to S3 or R2 in production.
- **Keys:**
  - `pending/<user id>/<uuid>`: from upload until Import is pressed;
  - `imports/<import id>/original`: moved there by `start`, kept forever, with
    the file name and content type on the Import row.
  
  "Download file" streams the bytes exactly as uploaded.
- **Cleanup:** a scheduled job (`start/scheduler.ts`, `@adonisjs/queue`
  scheduler) deletes `pending/` files older than a day.
- **Tests** use `drive.fake()`, except the worker-crash test, which needs a real
  disk shared by the two processes.

## 8. How permissions are enforced at every entry point

- **Rights model** (see spec question Q1). Each table grant is a set of rights
  for one user: view, add records, edit records, change columns, own. The four
  roles are presets:
  - viewer: view;
  - editor: view, add, edit;
  - column-changer: editor plus change columns;
  - owner: everything.
  
  "Edit but not add" is a grant with only edit. A module grant gives "create
  tables" in that module. The app admin (`users.is_admin`) has every right.
  Whoever creates a table, by hand or by import, becomes its owner.
- **One source.** Bouncer policies (§2.8) decide every right. `Rights` is
  loaded once per request, per user and table (a request-scoped binding in the
  container).
- **Entry points:**
  - **Routes:** everything but sign-in sits behind the `auth` middleware.
  - **Controllers:** every action calls `bouncer.with(Policy).authorize(…)`
    before calling a module; a denial is a 403 page, or JSON from the exception
    handler.
  - **What the importer offers:** the destinations, "A new table" per module,
    the modes, "Add as a new column", and the group fixes that change a column
    are filtered with the same policies, through the `Actor` (user plus Bouncer)
    passed to `Importer.review` and `RowsToFix.list`. So "View only", "Edit but
    not add" and "Can't change columns" are decided by the same code that
    refuses the request.
  - **`start`:** re-checks every right the draft needs, because a crafted
    request isn't limited to what the UI offered.
  - **The worker** has no HTTP context. It builds a Bouncer for the importing
    user (`new Bouncer(user, abilities, policies)`) and checks again before
    writing. If a right was removed since the preview, the import stops as
    Interrupted with the reason (Q12).
  - **Downloads:** "Download file" needs edit rights on the table; the app's
    Imports page needs admin; the assignee list holds only people who can fix.
  - **Inertia props:** shared data carries the computed rights so the UI hides
    what isn't allowed. The server enforces them whether or not the UI hides
    anything.

## 9. How runtime tables and columns are created safely

- **Names never come from people:**
  - Physical names are `data.t_<id>` and `c_<id>`, from metadata ids.
  - People's names live only in `data_tables.name` and `data_columns.name`,
    validated by VineJS (length 1–100; no control characters; unique per module
    or per table, ignoring letter case).
- **Types come from a closed map**, from column type to Postgres type:

  | Column type | Postgres type |
  |---|---|
  | Text, Long text, Email, URL, Phone, Single choice | `text` |
  | Whole number, Number, Currency, Percent | `numeric` |
  | Date | `date` |
  | Date & time | `timestamptz` (ms kept) |
  | Yes/No | `boolean` |
  | Multiple choice | `text[]` |
  | Link | `bigint`, with a foreign key to the linked table's id |

  Changing Text to Long text or adding an option changes metadata only, never
  DDL.
- **DDL goes through Lucid's schema builder bound to the transaction**
  (`trx.schema.withSchema('data').createTable(…)` and `.alterTable(…)`), so
  identifiers are always quoted by Knex. Data queries use the query builder,
  with bound identifiers and values; no SQL is built from strings.
- **The same transaction** holds the DDL and its metadata rows, and the
  `schema_version` bump. Either both exist or neither does.
- **Unique and key columns** get a real unique index:
  - Text-like columns index `lower(regexp_replace(c, '\s', '', 'g'))`, so the
    database enforces the same "ignoring letter case and spaces" rule the app
    checks (Q2).
  - Other types get a plain unique index.
  - The index is what makes concurrent saves safe.
- **Lock timeout on existing tables:** DDL on an existing table runs with `SET
  LOCAL lock_timeout = '5s'`, so it fails with a message instead of queueing
  behind long reads.
- **Readers during an import that adds a column.** That import holds an
  exclusive lock on the table until it commits. The table view reads with a
  short `lock_timeout` and shows that the table is busy with an import. This is
  a trade-off of all-or-nothing imports (Q15).
- **A separate Postgres schema, `data`,** keeps runtime tables out of Lucid's
  generated schema classes. The probe confirmed the generator only scans
  `public`. Test resets drop and recreate `data`.

## 10. The app's own tables (migrations)

| Table | Holds |
|---|---|
| `users` | email, password hash, name, `is_admin`, `time_zone`, `date_order`, `country` (each blank, which means use the browser's) |
| `modules`, `module_grants` | modules; who can create tables in each |
| `data_tables` | module, name, `key_column_id`, `display_column_id`, `owner_id`, `schema_version`, `deleted_at/by` (trash) |
| `data_columns` | table, position, name, type, required, unique, default, decimal places, currency, options (choices), link table |
| `table_grants` | user, table, can_view, can_add, can_edit, can_change_columns, is_owner |
| `record_history` | table, record, version, user, time, changes (jsonb), note |
| `comments` | table, and either record or row to fix, user, body, time |
| `imports` | everything in data-model.md, plus `started_at`, `total_rows`, `processed_rows`, `progress_note`, `preview_counts` (jsonb), `stop_reason`, `original_file_key`, `content_type` |
| `import_columns`, `import_added_records` | as data-model.md |
| `rows_to_fix` | as data-model.md, plus `version`; cells as jsonb `SourceCell`s |
| `queue_jobs`, `queue_schedules` | from `@adonisjs/queue` |

## 11. UI kit

- **shadcn/ui** components copied into `inertia/components/ui` (Radix
  primitives), on **Tailwind CSS 4** (`@tailwindcss/vite`).
- The starter kit's plain-CSS theme is replaced by shadcn's tokens, light and
  dark.
- Kept from the kit: `lucide-react` icons and `sonner` toasts.
- Components:
  - Button, Input, Select, Checkbox, Switch, RadioGroup;
  - Tabs, Table, Dialog, AlertDialog, Popover, Tooltip (the original value on
    hover), Command (table search), Badge, Progress.
- Contrast is checked in both themes with axe in the browser tests. The earlier
  builds failed on shadcn's default destructive colours in dark mode.

## 12. Testing

- **Japa suites:**
  - **unit:** Values, Workbook, the type suggestion. Each case table is one test
    named after its scenario, with a dataset row per case.
  - **functional:** HTTP and database. The importer runs end to end, with a
    real worker started in-process on the database adapter.
  - **browser:** `@japa/browser-client`, Playwright Chromium, already wired in
    the kit. Every "Try it" is checked through the UI here.
- **Test names** are exactly the scenario names. A small script checks both
  directions (each scenario has a test; each test names a scenario).
- **Test files are generated in code**, by a `WorkbookBuilder` helper on
  SheetJS: cells with explicit type, held value, number format and formula, and
  .xlsx, .xls and .csv output. A password-protected workbook is built as a
  compound file holding `EncryptionInfo` and `EncryptedPackage` (the structure
  Excel writes). The risk is the same library writing and reading; the read side
  was checked against openpyxl files above, and the verifier uses openpyxl.
- **Database:** each run creates `fb2_adonis_t_<random>`, migrates, and drops it
  at the end. Between tests, the public tables are truncated and the `data`
  schema is dropped and recreated.
- **Ports:** chosen by the OS.
- **The hard parts get their own tests from the slice that introduces them:**
  - two people importing or fixing at once;
  - a table changed after the preview;
  - a forced failure mid-import, and a worker killed mid-import;
  - real Excel cells;
  - the browser closed mid-import.
