# Design: Import from Excel or CSV, on AdonisJS 7

The spec in `openspec/changes/import-excel-or-csv/` is the authority on
behaviour; this file says how it is built. Framework choices, with alternatives
and anything hand-rolled, are in `FRAMEWORK-USAGE.md`. Open questions are in
`docs/spec-questions.md`.

**History:**
- Phase 1 design: commit 9dd81dc.
- Revised after the design review
  (`runs/v2/adonis/DESIGN-REVIEW.md`, APPROVE WITH CHANGES): all 12 required
  changes are folded in, marked **[R1]**–**[R12]** where they land, plus the
  optional ones taken, marked **[O1]**–**[O8]**.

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
   │      start, run)         ├── RecordStore       (the one row-write path: check, save, remove)
   │                          ├── TableCatalog      (create tables and columns at runtime)
   │                          └── RowsToFix.hold    (put rows that don't fit into the table's Rows to fix)
   ├── ImportHistory  (list, undo warning, undo, download, run again)
   ├── RowsToFix      (list, edit, group fix, discard, assign, comment, export)
   │                          └── RecordStore, Values, TableCatalog
   ├── TableCatalog   (modules, tables, columns, trash; also used by the table view)
   └── Access         (Bouncer policies: the only place rights are decided)
 Worker:  ImportJob ──► Importer.run(importId);  SweepStalledImports (scheduled)
 Shared with the browser:
   shared/display.ts    how a stored value is shown
   shared/messages.ts   exact wording
   shared/keys.ts       normalizeKey()
```

### 2.1 Values: reading cell values (`app/values/`)

**What it hides:** every rule in `tables/reading-cell-values` and the type
suggestion table: one reader per column type, Excel's 15 significant digits,
serial dates to the millisecond, percent and currency formats, text dates, phone
tidying, link matching, choice spellings, trimming, and the wording of every
reason.

**Interface:**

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
suggestType(cells: SourceCell[]): { type: ColumnType; why: string }

/** How one column reads its cells: the defaults chosen for me, each shown and overridable. */
decideReading(cells: SourceCell[], column: ColumnShape, me: PersonSettings,
              overrides: ReadingOverrides): ColumnReading
//   ColumnReading = { decimalPlaces, currency, dateOrder, timeZone, phoneCountry,
//                     percentReading, keepAsWritten, mergedSpellings, notes: Note[] }
//   Notes are what the review prints ("2 decimal places, as most cells show",
//   "Times read as India Standard Time", "https:// added to 14 links"), each with its override.

/** Read one cell into one column. Pure, except links, which use a prepared index. */
readCell(cell: SourceCell, column: ColumnShape, reading: ColumnReading, links?: LinkIndex): CellRead
//   CellRead = { fits: true; value: StoredValue; tidied?: TidyKind }
//            | { fits: false; reason: Reason }       // Reason is a code plus its parameters
```

`describeProblem(columnName, cell, reason)` in `shared/messages.ts` turns a
reason into the exact text, `Rating: “n/a” isn't a whole number`, or
`Supplier name: is blank` when the cell is blank. Every message in the spec is
written once, there.

**One reader per type, behind `readCell`.** This is the internal seam its unit
tests use. The readers are `text`, `long_text`, `whole_number`, `number`,
`currency`, `percent`, `date`, `date_time`, `yes_no`, `single_choice`,
`multiple_choice`, `email`, `url`, `phone` and `link`.

**[R7] Two rules per reader where suggestion and reading differ.** Each reader
has `read` (does the value fit this column, and as what). Where the suggestion
table's "a value fits when it is" differs from reading, it also has
`looksLike` (does the value suggest this type). `suggestType` uses `looksLike`
where it exists, and `read` otherwise:

| Type | `looksLike` (suggestion) | `read` (import into an existing or chosen column) |
|---|---|---|
| Percent | an Excel number cell whose format is a percent | also a plain number (12.5 is 12.5%), a text number, or text "12.5%" |
| Currency | an Excel number cell whose format has a currency | also a plain number or a text number (the column's currency is used); a cell in another currency doesn't fit |
| Phone | text matching the phone rule, never with a leading 0 plus digits only (00042); a number cell of 10–15 digits | the same rule, applied to text and number cells: 7–15 digits with a +, space, dash, dot or bracket, or 10–15 digits alone. So "12" doesn't fit and "044-2345 6789" fits |
| Yes/No | Yes/No/Y/N/1/0/true/false or a TRUE/FALSE cell | the same |
| Others | the same as `read` | |

Without the split, every number column would be suggested as Percent, because
Percent comes 2nd in the list and Whole number 5th.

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

**[R11] Keys and links:**
- `normalizeKey(value)`, in `shared/keys.ts`, is lower case with every
  whitespace character removed, for text-like key and unique columns, and the
  canonical decimal string for numbers. There is one function, used in three
  places:
  - RecordStore's in-file comparison ("is also in row n");
  - RecordStore's comparison against the table ("already exists",
    "matches no row");
  - TableCatalog's unique-index expression, which is SQL generated from the
    same definition (`lower(regexp_replace(c, '\s', '', 'g'))`). A unit test
    checks that the SQL and the TypeScript agree on a list of values, including
    Unicode spaces.
- **Links** match the key column, then the display column, ignoring letter case
  only (`lower(x) = lower(y)`), never spaces, and never the record id.

**[O3] Phone tidying:**
1. Try libphonenumber-js first: `parsePhoneNumber(text, country)`, and when the
   number is valid for that country, use `formatInternational()`. This gives
   "+91 98000 40001" for 9800040001, and "+91 44 2345 6789" for
   "044-2345 6789".
2. When it is not valid, use the fallback rule: drop the trunk 0, separators
   become spaces, prefix "+<code> ". That gives "+94 44 2345 6789" for Sri
   Lanka.
3. A number already starting with + is kept as written (Q10, provisional).

### 2.2 Workbook: parsing a file (`app/imports/workbook.ts`)

**What it hides:** SheetJS options, format sniffing, sheet visibility, the BOM,
sparse rows, and the mapping from SheetJS cells to `SourceCell`.

```ts
openWorkbook(bytes: Buffer, fileName: string): Workbook
//   throws NotASpreadsheet | PasswordProtected (each carries its exact message)
Workbook = {
  format: 'xlsx' | 'xls' | 'csv'
  sheets: { name: string; hidden: boolean; dataRows: number }[]
  defaultSheet: string                 // Q4: the first visible sheet with a header of ≥2 filled cells and a row below it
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

### 2.3 Importer: the import pipeline (`app/imports/`)

**What it hides:** parse, then header, then destination, then map, then check,
then preview, then apply. Callers never see these steps. The review screen and
the real import run the same code. The preview is a pure read, and apply is
that same computation followed by saving.

```ts
class Importer {
  /** Keep the uploaded file in Drive under a key the server builds (pending/<user id>/<uuid>) [R12]. */
  upload(me: Actor, file: MultipartFile): Promise<{ uploadId: string; fileName: string }>

  /** What the wizard shows up to `step`, from the file and my choices so far.
   *  Lazy per step [R10]: the preview's row check runs only for step 'preview'. */
  review(me: Actor, draft: ImportDraft, step: ReviewStep): Promise<Review>

  /** Re-review; refuse if anything blocks; create the Import and Import columns,
   *  move the file to imports/<id>/, dispatch the job. Returns at once. */
  start(me: Actor, draft: ImportDraft, confirmations: { updates?: number }): Promise<ImportId>

  /** Called only by ImportJob in the worker. */
  run(importId: ImportId): Promise<void>
}
```

- **[O2] No god file.** Inside, the module is split into files behind these
  four methods: `header_finder`, `destination_ranker`, `column_planner`,
  `row_checker` and `runner`. Only `importer.ts` is imported by callers.
- **`ImportDraft` holds only what I chose:** the upload id (never a Drive key),
  the sheet, the header row or "no header", the destination, per-file-column
  overrides (action, name, type, required, unique, key, link, decimal places,
  currency, date order, time zone, phone country, percent reading,
  kept-as-written), the mode, the match column, the module I started from, and
  my browser's time zone and locale.
- **Defaults are filled in by `review`, not stored**, so each one is shown with
  its reason and dropping an override brings the default back.
- **`Review`** is one object; each wizard step renders a slice of it. It carries
  sheets, the first 10 rows, the header, the destination and its candidates,
  the columns with samples and counts, the modes, the preview, and `blockers`.
  "See which values don't fit" is capped at the first 100 rows per column, with
  "and <n> more" **[O7]**.
- **[R6] Late replies are discarded.**
  - The page keeps a monotonic `draftRevision`, sends it with every review
    request, and the server echoes it in `Review`.
  - The page renders a response only if its revision is the latest it sent, and
    cancels the previous request through an `AbortSignal` passed to the Tuyau
    client (`client.request('imports.review', { body, signal })`).
  - Built in slice 1 with Tuyau rather than `useHttp`. `useHttp().cancel()`
    exists in the shipped `@inertiajs/react` 3.7, but `useHttp` keeps the request
    data as hook state, so a submit right after a change could send the
    previous draft. That is the race this rule exists to prevent.
  - Inputs debounce at 250 ms; clicks send at once.
  - Cancelling alone could still render a reply that was already on the wire;
    the revision closes that gap.
- **[R10] Bounding the web process:**
  - **Parsed workbooks:** cached in `@adonisjs/cache`'s memory store, with at most
    3 entries and a 15-minute TTL. A miss re-parses.
  - **Column analysis:** samples, suggestion, reading and fit counts per (upload,
    sheet, header row) are memoised in the same entry, so changing a column's
    type re-reads one column, not the sheet.
  - **The preview's row check** runs only on the preview step.
  - **Measurement:** slice 1 measures a 50,000-row review per step and records
    the times in `docs/progress.md`. If any step blocks the event loop for more
    than about 1 s, the analysis moves to a `worker_threads` worker behind the
    same interface.

**[R2] Inside `run`:** the order of steps, and the lock order (written once
here, used everywhere):

1. **Claim the run.** This is an autocommit statement, outside any transaction:
   `UPDATE imports SET started_at = now(), heartbeat_at = now() WHERE id = ? AND status = 'importing' AND attempt = ? AND started_at IS NULL RETURNING id`.
   The job carries its attempt (1, or the next one after Run again). If no row
   comes back, this is a second delivery: mark this attempt Interrupted (only
   while it is still the current one) and return **[R1b]**. While it runs, the
   worker writes `heartbeat_at` every 5 s (§5).
2. **Open the transaction**, and take the per-table advisory lock
   (`pg_advisory_xact_lock(<imports key>, table id)`), the blocking form
   **[O1]**. Before blocking, an autocommit progress write sets "Waiting for
   another import into Products to finish". A new table locks its module id
   plus the lowercased name instead.
3. **Take the metadata row `FOR SHARE`** (`data_tables`), and load the table's
   current columns and `schema_version`.
4. **Load the file** from Drive. Rebuild the plan from the stored Import
   columns. If a mapped column was removed or retyped since the preview, stop
   as Interrupted with a reason **[R3]**.
5. **Read every cell and resolve links.** No writes yet; the table is only
   read. The table's rules are decided per batch by `RecordStore.save`
   (in memory, plus key lookups), so there is no separate check pass.
6. **DDL:** `CREATE TABLE` (new table) or `ALTER TABLE … ADD COLUMN` (added
   columns), and their metadata rows.
   - The ACCESS EXCLUSIVE lock this takes is now held only for the write phase
     (seconds), not the whole import. That answers Q15.
   - Import DDL has no `lock_timeout`; readers' queries are short **[R2]**.
7. **Write** the batches with `RecordStore.save` (1,000 rows each), and hold the
   rows that don't fit with `RowsToFix.hold`. After each batch, an autocommit
   progress write.
8. **Final statement in the transaction:** `UPDATE imports SET status='done',
   counts… WHERE id = ? AND status = 'importing' AND attempt = ?`. This is the
   only time the transaction touches the `imports` row **[R1]**. When it finds
   nothing to update (the import was marked Interrupted, or run again, while
   this worker was away), the run throws and everything rolls back.
9. **Commit.**

**Lock order for every path:** advisory lock, then `imports` row, then
`data_tables` metadata row, then DDL, then `rows_to_fix` rows, then records.

| Path | Locks it takes, in that order |
|---|---|
| Run | advisory lock; metadata row `FOR SHARE`; DDL; rows. The `imports` row only in the final statement |
| Undo | `imports` row `FOR UPDATE`, refused while `importing` **[R8]**; rows to fix `FOR UPDATE`; records |
| Fix | the table's advisory lock, with a 5 s `lock_timeout` (V10: it waits for an import into the table, then says "An import into Suppliers is running; try again in a moment."); `imports` row `FOR KEY SHARE`, with a status check, refused if `undone`; the row to fix `FOR UPDATE`; the record **[R8]** |
| Column change (group fix "Add as an option", "Make Long text") | metadata row `FOR UPDATE` *before* any DDL **[R2]** |

### 2.4 RecordStore: the one row-write path (`app/records/record_store.ts`)

**What it hides:** the table's own rules and how a row is written:
- required;
- unique and key, within the batch and against the table, both through
  `normalizeKey`;
- matching for updates;
- in an update, a blank cell keeps the stored value;
- "unchanged" detection;
- version numbers, history rows, Added record rows;
- batching;
- turning a unique-index violation into "already exists".

```ts
class RecordStore {
  /** A table that exists, or a planned new table (no rows yet). Without trx, each call opens its own [O2]. */
  static for(table: TableShape, trx?: TransactionClientContract): RecordStore

  /** Decide each row's outcome without writing anything. Used by the preview and by run step 5. */
  check(rows: RowWrite[]): Promise<RowOutcome[]>

  /** Write the rows that check() said fit (checks again first: the same decision). */
  save(rows: RowWrite[], by: User, context: { importId?: number; note?: string }): Promise<RowOutcome[]>

  /** Delete records with a history row each; refused with the linking rows when any link to them [R9]. */
  remove(recordIds: number[], by: User, note: string): Promise<{ removed: number } | { linkedFrom: LinkUse[] }>
}
RowWrite   = { ref: number; action: 'add' | 'update' | 'add-or-update'; matchOn?: ColumnId;
               cells: Map<ColumnId, CellRead> }
RowOutcome = { ref; result: 'added' | 'updated' | 'unchanged'; recordId }
           | { ref; result: 'problems'; problems: Problem[]; action: 'add' | 'update'; matchedRecordId?: number }
```

- A row's problems are its cell problems plus its rule problems, in table column
  order. That is how "A row with two bad cells" counts once.
- `check` only reads, so the preview never touches a sequence. That keeps the
  "I cancel" promise.
- **Writes:** multi-row `INSERT … RETURNING id` and `UPDATE … FROM (VALUES …)`.
  Each batch runs in a savepoint. When a unique index rejects a batch, the
  batch is retried row by row in per-row savepoints, and the offending rows come
  back as problems with "already exists".
- **Every batch awaits database I/O**, so the queue's heartbeat timer keeps
  running **[R1c]**.

### 2.5 TableCatalog: modules, tables, columns, trash (`app/tables/`)

```ts
TableCatalog.createTable(trx, { module, name, columns: ColumnSpec[], owner }): Promise<DataTable>
TableCatalog.addColumn(trx, table, spec: ColumnSpec): Promise<DataColumn>
TableCatalog.changeColumn(table, column, change: { addOption: string } | { type: 'long_text' }, by)
TableCatalog.holdForImport(trx, table): Promise<TableShape>  // metadata row FOR SHARE + current columns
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

- **Cells kept on a waiting row:** original cells by file column, and current
  cells by table column. An edit replaces a current cell with
  `{ kind: 'text' }` and rechecks the row through `Values.readCell` and
  `RecordStore`, in one transaction for that row.
- **How typed text is read:** with the import column's choices; a column with
  no import column (added later) uses the fixer's profile settings (Q6).
- **When it fits:** the row is saved as the action it remembers. An update is
  matched again on the import's match column.
- **Group fixes:** a loop of independent one-row saves, each in its own
  transaction. A fix that changes a column ("Add Pune as an option", "Make
  Notes Long text") first changes the column through
  `TableCatalog.changeColumn`.
- **[R4] Rechecked problems are persisted; one rule.** `list` rechecks the rows
  it is about to show. When a result changed, it writes `problems` and
  `matched_record` back (an idempotent `UPDATE … WHERE id = ? AND version = ?`;
  two people listing at once race benignly). The following read the persisted
  values, never their own recheck:
  - Filter by problem;
  - "Fix a group at once" with "all";
  - the group-fix counts ("Round all 3");
  - "4 of 18 left to fix";
  - the export.
  
  The rows a group fix acts on are each rechecked inside their own save anyway.
- **[R5] The cell editor survives a reload under it.** This is FAIL O/P/Q/R of
  the earlier build.
  - The editor captures the row's `version` and the cell's value when editing
    starts, and always sends that version, never the latest prop.
  - A refresh of the list (after a fix, a group fix, another person's save, or
    a poll) never replaces the row under an open editor, nor its captured
    version. The editor renders from its own state, keyed by row id, not by
    position.
  - When the server answers `StaleRowToFix` (409), the editor closes. The row
    is shown as it is now, with the notice "Asha changed this row while you
    were editing it. Your change wasn't saved; here is the row as it is now."
    The typed value stays in the editor, so it can be sent again.
  - Slice 4 adds a browser test: an edit is open, another session saves the
    row, then Enter.
- **[R12] Rights per row action.** `RowToFixPolicy.fix(user, row)` needs
  addRecords for an `add` row and editRecords for an `update` row. Discard and
  assign need add or edit. Comment needs view.

### 2.7 ImportHistory (`app/imports/import_history.ts`)

```ts
ImportHistory.lines(me, scope: { tableId } | 'all'): Promise<ImportLine[]>
ImportHistory.undoWarning(me, importId): Promise<UndoWarning>   // texts, plus blocked: linking rows [R9]
ImportHistory.undo(me, importId): Promise<void>
ImportHistory.runAgain(me, importId): Promise<void>
ImportHistory.download(me, importId): Promise<{ stream; fileName; contentType }>
```

- **[R8] Undo:**
  1. Take the `imports` row `FOR UPDATE`; refuse while it is `importing`.
  2. For an import that created a table: trash the table.
  3. Otherwise: `RecordStore.remove(added record ids, me, 'import undone')`,
     which is blocked if other rows link to them **[R9]**. Then discard the
     open rows to fix with "import undone", and set `undone`. All in one
     transaction.
- **[R1a] Run again:**
  `UPDATE imports SET status = 'importing', attempt = attempt + 1, started_at = NULL, heartbeat_at = NULL, stop_reason = NULL, processed_rows = 0 WHERE id = ? AND status = 'interrupted' RETURNING attempt`,
  in autocommit. It dispatches a job for that attempt only when a row came
  back, so a double click can't start two runs, and an older attempt's worker
  can't write to the new one.
- **Lines** (`ImportHistory.lines`) are plain objects built by the module; each
  line's rights (download, undo, run again) come from `ImportPolicy`. Reading
  lines, or an import's page, first runs the stalled-import sweep (§5).

### 2.8 Access: permissions (`app/policies/`, `app/access/`)

Bouncer policies are the only place a right is decided:
- `TablePolicy`: view, addRecords, editRecords, changeColumns, own;
- `ModulePolicy`: createTables;
- `ImportPolicy`: viewAll, undo, download, runAgain;
- `RowToFixPolicy`: fix(row), discard, assign, comment, beAssigned.

Each policy reads one cached `Rights` value per user and table (§8).

### 2.9 Browser side (`inertia/`)

- **Import wizard:** `pages/imports/new.tsx`. One page with steps (File, Header
  row, Destination, Columns or Map and mode, Preview), driven by the server's
  `Review`. The page holds only the draft and `draftRevision`.
- **Import progress and summary:** `pages/imports/show.tsx`, kept current with
  `usePoll` (a partial reload of the `import` prop every second while it runs).
- **Table view:** `pages/tables/show.tsx`, read-only, with the tabs Records,
  Imports and Rows to fix (n).
- **Rows to fix:** `components/rows_to_fix/*` for the list, filters, cell editor,
  group fixes, assign, comments, discard and export.
- **Other pages:** sign-in, profile settings, modules and tables, trash,
  members, and the admin's Imports page.
- **Shared with the server:** `shared/display.ts`, `shared/messages.ts` and
  `shared/keys.ts`.

## 3. How files are parsed

SheetJS 0.20.3, from the official CDN tarball. It is the only maintained
JavaScript reader that handles .xls as well as .xlsx and CSV. It exposes each
cell's held value, number format, shown text and formula, and it detects
encrypted workbooks.

**[O5]** The tarball is vendored under `vendor/xlsx-0.20.3.tgz` and referenced
as `file:vendor/…`, so a fresh clone installs without reaching
cdn.sheetjs.com.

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

A NUL character can only arrive through CSV; Postgres text can't hold it (Q3).

## 4. How a 50,000-row import runs, and how progress is reported

- **Background job.** Pressing Import calls `Importer.start`, which:
  1. re-runs the review including the preview;
  2. checks the typed confirmation against the update count it computes now,
     and refuses with "The table changed; preview again" when the two differ
     **[O6]**;
  3. inserts the Import (status `importing`, total rows, the preview's counts,
     and the preview's failing row numbers **[R3]**) and its Import columns;
  4. moves the file to `imports/<id>/`;
  5. dispatches `ImportJob` through `@adonisjs/queue`.
  
  The request returns at once. The browser goes to the import's page.
- **Worker.** `node ace queue:work` runs the job, which calls
  `Importer.run(importId)`. Closing the browser changes nothing, because the
  work never lived in a request ("Closing the browser").
- **Queue settings [R1c]:**
  - `worker.stalledThreshold: '30s'` and `stalledInterval: '15s'` are set
    explicitly. The heartbeat runs at half the threshold.
  - `maxStalledCount: 1`.
  - `ImportJob`: `maxRetries: 0`, `failed()` marks Interrupted.
  - **[O4]** The migration runs `QueueSchemaService.createJobsTable()`,
    `createSchedulesTable()` and `addDedupColumns()`. `@boringnode/queue` is
    pinned to an exact version alongside `@adonisjs/queue`.
- **Progress:**
  - After each batch, the runner writes `processed_rows`, `progress_note` and
    `progress_at` on the Import, as an autocommit statement on a separate
    connection.
  - The import transaction holds no lock on that row until its final statement
    **[R1]**, so these writes never wait.
  - The import page polls every second (`usePoll`) and shows "<n> of 50,000
    imported".
  - Transmit (server-sent events) was rejected: the worker is a separate
    process, and Transmit needs Redis or MQTT to broadcast across processes.
- **Speed.** About 0.7 s parsing 50,000 rows. Existing keys are loaded once into
  sets. Links are resolved with one query per batch. Writes are batched, 1,000
  rows each.
- **Limit.** A sheet with 50,001 data rows is refused at review time, with "This
  sheet has 50,001 rows; the limit is 50,000 per import.", and Import is
  disabled.

## 5. Transactions: why nothing is half-done

- **One import, one transaction.** Everything happens in one Lucid
  `db.transaction`, in the order of §2.3:
  - the table's creation or added columns, and their metadata;
  - every insert and update, with its history rows and Added record rows;
  - every Row to fix;
  - the final status `done`.
  
  Postgres DDL is transactional, so if anything throws, or the process dies,
  all of it is rolled back. The probe confirmed both a thrown error and a
  SIGKILLed worker leave nothing.
- **[R1] Run markers live outside the transaction.** Three kinds of write to
  the `imports` row are autocommit statements, never inside the import's
  transaction:
  - the run claim (`started_at`);
  - progress;
  - the Interrupted mark.
  
  The transaction writes the row only in its final statement. So:
  - a killed worker can't roll back the claim, and a redelivery always sees
    that the run had started;
  - progress writes never wait on the transaction.
- **Marking an import Interrupted:**
  - *A thrown error* (including the test's forced failure): `failed()` runs
    `UPDATE … SET status='interrupted' WHERE id=? AND status='importing'`.
  - *A crashed or killed worker:* stall recovery re-queues the job once. The
    redelivered run finds `started_at` already set and marks the import
    Interrupted (§2.3 step 1). It is never re-run behind anyone's back.
  - *A worker that dies or goes quiet* (asked for after checkpoint 2): a
    running worker writes `heartbeat_at` every 5 s, even inside a slow batch.
    `sweepStalledImports` marks as Interrupted every import that is
    `importing`, has a `started_at` and no heartbeat for 30 s: "The import
    stopped: its worker stopped responding at <time>. Nothing was saved." It
    runs every minute (the scheduler) and whenever an import's page or the
    history is read, so a dead worker shows as stopped well under a minute
    after it died. An import still waiting for a worker (not claimed) is left
    alone. A job that stalls a second time is deleted without `failed()` **[R1d]**;
    the heartbeat makes that safe too.
  - *A worker that wakes up late:* its claim, progress, heartbeat and final
    statement all require `status = 'importing'` and its own attempt, so after
    the import was marked Interrupted (or run again) it changes nothing, and
    its transaction rolls back (§2.3 step 8).
  - The import page shows "No progress since <time>" when a live worker has
    written no batch for 2 minutes (for example while it waits behind another
    import, which it also says).
- **The forced failure in tests:** an internal seam, `ImportCheckpoints`, a
  container binding the runner calls after each batch. Tests swap it with
  `app.container.swap` for one that throws after row 5,000. Production binds a
  no-op.
- **A row is never half-saved:**
  - a record's write, its version bump, its history row and its Added record
    row are written together;
  - a fixed row's save and its status change share one transaction;
  - each batch runs in a savepoint, with a row-by-row fallback.
- **Undo** is one transaction (§2.7).

## 6. Versions and concurrency

- **Record versions.** Every runtime row has `version` (starts at 1), plus
  `created_by/at` and `updated_by/at`. Each save adds 1 and writes a
  `record_history` row (changes, user, time, note such as "rounded"). An
  unchanged row isn't written. "Sam changed 3 rows since" comes from history
  rows by people other than the importer after the import.
- **[R3] A table changed after the preview:**
  - `start` stores the preview's failing row numbers on the Import (jsonb array,
    at most 50,000 integers).
  - `run` reloads the table under the locks and checks every row again.
  - <n> in "<n> more rows went to Rows to fix because the table changed after
    the preview" is the number of rows that fail now and were *not* in the
    stored set. It is exact even when a change fixes some rows and breaks
    others, and shown only when it is above 0.
  - A mapped column removed or retyped since the preview stops the import as
    Interrupted with the reason (Q12).
- **Column changes during an import.** The run holds the metadata row
  `FOR SHARE`; a column change takes it `FOR UPDATE` before any DDL, so it
  waits for the import to finish. The import sees one schema from start to end.
- **Two people importing into the same table** queue on the per-table advisory
  lock (§2.3 step 2), with the waiting note shown. This keeps "already exists"
  and "is also in row n" deterministic, and rules out deadlocks between two
  large imports. Imports into different tables run in parallel (worker
  concurrency 2).
- **Importing while someone fixes rows:**
  - A fix doesn't take the advisory lock; it is a one-row transaction.
  - A clash on a key is decided by the unique index: the import's batch falls
    back to row by row, and the row goes to Rows to fix with "already exists".
  - The lock modes in §2.3 make undo, fix and run safe against each other:
    - undo's `FOR UPDATE` on the `imports` row conflicts with a fix's
      `FOR KEY SHARE`;
    - so a fix can't add a record from an import that undo is removing;
    - and a fix of an undone import's row is refused **[R8]**.
- **Two people fixing the same row:** the row's `version` and the editor rules
  in §2.6 **[R5]**.
- **A double press of Import or Run again:**
  - `start` creates one Import per request and dispatches with
    `.dedup({ id: 'import:<id>' })`;
  - Run again is the conditional UPDATE in §2.7 **[R1a]**;
  - the run claim stops any second run.
- **Record ids.** The preview never inserts, so it never uses ids. An
  interrupted import does use sequence values (Postgres sequences aren't
  transactional); the spec promises no gap only for a cancelled preview.

## 7. Where original files are stored

- **Drive**, `fs` disk at `storage/` (gitignored), with `serveFiles: false`.
  Files are served only through a controller, after the policy check.
  `DRIVE_DISK` can switch to S3 or R2.
- **[R12] Keys are built by the server, never taken from a request:**
  - `pending/<user id>/<uuid>`: from upload until Import is pressed. The client
    only ever holds the uuid, and the server rebuilds the key from the
    signed-in user and the uuid, so someone else's upload can't be named.
  - `imports/<import id>/original`: moved there by `start`, kept forever, with
    the file name and content type on the Import row.
  
  "Download file" streams the bytes exactly as uploaded.
- **Cleanup:** a scheduled job deletes `pending/` files older than a day.
- **Tests** use a real disk with a root of their own per run
  (`DRIVE_ROOT=tmp/test-storage/<db>`), so a worker in a separate process
  sees the same files and no test writes into `storage/`.

## 8. How permissions are enforced at every entry point

- **Rights model (Q1, decided by the owner):**
  - A table grant is a set of rights for one user: view, add records, edit
    records, change columns, own.
  - Viewer, Editor and Owner are presets: viewer is view; editor is view, add
    and edit; owner is everything. Column-changer is editor plus change
    columns.
  - "Edit but not add" is a grant with only edit.
  - A module grant gives "create tables" in that module.
  - The app admin (`users.is_admin`) has every right.
  - Whoever creates a table, by hand or by import, becomes its owner.
- **One source.** Bouncer policies (§2.8) decide every right. `Rights` is
  loaded once per request, per user and table.
- **Entry points:**
  - **Routes:** everything but sign-in sits behind the `auth` middleware.
  - **Controllers:** every action calls `bouncer.with(Policy).authorize(…)`
    before calling a module.
  - **What the importer offers:** the destinations, "A new table" per module,
    the modes, "Add as a new column", and the group fixes that change a column
    are filtered with the same policies, through the `Actor` (user plus
    Bouncer).
  - **`start`:** re-checks every right the draft needs.
  - **The worker** builds a Bouncer for the importing user and checks again
    before writing. If a right has been removed, the import stops as
    Interrupted with the reason (Q12).
  - **Rows to fix:** checked per row action **[R12]**.
  - **Downloads:** "Download file" needs edit rights on the table; the app's
    Imports page needs admin; the assignee list holds only people who can fix.
  - **Inertia props:** shared data carries the computed rights for the UI. The
    server enforces them regardless.

## 9. How runtime tables and columns are created safely

- **Names never come from people:**
  - Physical names are `data.t_<id>` and `c_<id>`, from metadata ids.
  - People's names live only in metadata, validated by VineJS (length 1–100;
    no control characters; unique per module or per table, ignoring letter
    case).
- **Types come from a closed map**, from column type to Postgres type:

  | Column type | Postgres type |
  |---|---|
  | Text, Long text, Email, URL, Phone, Single choice | `text` |
  | Whole number, Number, Currency, Percent | `numeric` |
  | Date | `date` |
  | Date & time | `timestamptz` |
  | Yes/No | `boolean` |
  | Multiple choice | `text[]` |
  | Link | `bigint` |

  Changing Text to Long text or adding an option changes metadata only.
- **[R9] Links** get a foreign key `ON DELETE RESTRICT`, so a link is never
  blanked by a delete. Undo is blocked with "<n> rows in <table> link to these
  rows", provisional, for the owner to confirm (Q18).
- **DDL goes through Lucid's schema builder bound to the transaction**
  (`trx.schema.withSchema('data')`), so identifiers are always quoted by Knex.
  Data queries use the query builder, with bound identifiers and values.
- **The same transaction** holds the DDL, its metadata rows, and the
  `schema_version` bump.
- **[R11] Unique and key columns** get a real unique index on the
  `normalizeKey` expression for text-like columns, and a plain one otherwise.
  The index is what makes concurrent saves safe.
- **[R2] Lock timeouts.** Import DDL runs at the end of the run (§2.3 step 6)
  with no `lock_timeout`. A column change made by a person (a group fix) runs
  with `SET LOCAL lock_timeout = '5s'` and reports "Products is being changed
  by an import. Try again when it finishes." if it can't get the lock.
- **A separate Postgres schema, `data`,** keeps runtime tables out of Lucid's
  generated schema classes (*checked*). Test resets drop and recreate it.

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
| `imports` | everything in data-model.md, plus `started_at`, `total_rows`, `processed_rows`, `progress_note`, `progress_at`, `preview_counts` and `preview_failing_rows` (jsonb), `stop_reason`, `original_file_key`, `content_type` |
| `import_columns`, `import_added_records` | as data-model.md |
| `rows_to_fix` | as data-model.md, plus `version`; cells as jsonb `SourceCell`s |
| `queue_jobs`, `queue_schedules` | from `@adonisjs/queue` (with the dedup columns) |

## 11. UI kit

- **shadcn/ui** components copied into `inertia/components/ui` (Radix
  primitives), on **Tailwind CSS 4** (`@tailwindcss/vite`).
- The starter kit's plain-CSS theme is replaced by shadcn's tokens, light and
  dark.
- Kept from the kit: `lucide-react` icons and `sonner` toasts.
- Contrast is checked in both themes with axe in the browser tests.

## 12. Testing

- **Japa suites:**
  - **unit:** Values, Workbook, the type suggestion, `normalizeKey` (SQL
    against TypeScript). Each case table is one test named after its scenario,
    with a dataset row per case.
  - **functional:** HTTP and database. The importer runs end to end, with a
    real worker in-process on the database adapter.
  - **browser:** `@japa/browser-client`, Playwright Chromium. Every "Try it" is
    checked through the UI.
- **Test names** are exactly the scenario names. A script checks both
  directions.
- **Test files are generated in code**, by a `WorkbookBuilder` helper on
  SheetJS (explicit cell type, value, format and formula; .xlsx, .xls and .csv;
  an encrypted compound file).
- **Database:** each run creates `fb2_adonis_t_<random>` and drops it at the
  end. Between tests, the public tables are truncated and the `data` schema is
  recreated.
- **Ports:** chosen by the OS.
- **The hard parts get tests from the slice that introduces them:**
  - two people importing or fixing at once;
  - a table changed after the preview, including one change that fixes rows
    while another breaks them **[R3]**;
  - a forced failure mid-import, and a worker killed mid-import;
  - real Excel cells;
  - the browser closed mid-import;
  - the editor under a reload (slice 4) **[R5]**;
  - late review replies **[R6]**;
  - the undo and restore round trip **[O8]**.

## 13. Built beyond the spec

Things built that no scenario of this change describes, and why:

| What | Why |
|---|---|
| Profile settings page (time zone, date order, country) | Foundation in the brief ("profile settings"); the reading rules depend on it |
| Modules page and the read-only table view | Foundation in the brief, so every "Try it" can be done |
| The axe scan of every screen, light and dark | Contrast failures sank the earlier builds |
| `npm run trace` | CONVENTIONS.md §5 traceability, both directions |
| `node ace try-it:files` | Writes each slice's "Try it" spreadsheets |
| `SweepStalledImports`, the worker heartbeat and attempt numbers, and the "No progress since …" line | design [R1d], and the coordinator after checkpoint 2: a dead worker's import shows as stopped within 30 s, and a late worker can't commit |
| Remove table, and the Trash page with Restore | "Undo a new table" sends the table to the trash; slice 6's Try it restores it and removes a table. The table designer would own these |
| A seeded "Stock items" table that Sam can only view | Slice 7's Try it, without a members page |
| `RecordStore`'s unique-index fallback (savepoint, then row by row) | §2.4; two saves of one key at the same moment give "already exists", never a 500 |
| A test run that fails, not hangs, when a test leaves a transaction open | Found while diagnosing a hung run (idle_in_transaction_session_timeout, a bounded app close, an explicit exit) |
| "Import into <table>" on a line interrupted because someone took the name first | The final spec's "Someone took the name first" names the action; it makes the stored file a new upload and opens the wizard into that table |
| `config/imports.ts` `readXls` | .xls is optional in the final spec; on here, and off only to show the refusal |
| Daily cleanup of uploads never imported | Uploads are kept in Drive until Import is pressed |
| "Saved as “Code (2)”: another column is called Code" | F5 and Q20: a renamed column that clashes gets " (2)" and says why |
| "(no saved value)" in the review | F9: a formula with no value has nothing to quote |
| Generic message for database errors; ids limited to integer range | F4 |
