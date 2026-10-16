# Design: Import from Excel or CSV (Elysia on Bun)

How the Import change and its thin foundation are built. The spec in
`openspec/changes/import-excel-or-csv/` is the authority on behaviour; this file
covers how it is built. Framework choices and anything hand-rolled are listed in
`FRAMEWORK-USAGE.md`. Open questions are in `docs/spec-questions.md`.

## 1. Shape in one paragraph

There is one Bun process. Elysia serves the JSON API under `/api` and, in production,
the built React app. The browser drives the import wizard by sending the person's
choices so far to a single **plan** endpoint. That endpoint answers with everything
the wizard shows: the sheets, the first 10 rows, the destination, each column's type
with its reason, the counts and the preview. Nothing is written while planning.
Pressing Import creates the Import line and queues a **pg-boss** job in one
transaction. The job applies the whole import in **one database transaction**, so it
either fully commits or leaves nothing. While it runs, it reports progress on a
separate connection, and the browser polls for it. Every value is read by one
**cells** module. Every row, whether it comes from an import or from Rows to fix, is
saved through one **records** module, which applies the table's rules. Runtime tables
are real Postgres tables named `t_<id>`, with columns named `c_<id>`. They are created
inside the same transactions.

## 2. Module map

Each module is a folder with one `index.ts` that exports its interface. Nothing
imports from inside another module's folder. Modules marked *pure* do no I/O and are
tested directly. The others are tested against a real throwaway Postgres database
through their interface or through the HTTP API.

```
src/
  shared/            wording, display (pure; used by server and browser)
  server/
    spreadsheet/     file bytes -> sheets of source cells          (pure)
    cells/           reading cell values, type suggestion           (pure)
    designs/         modules, tables, columns, DDL, trash, locks
    access/          rights, and the Elysia auth/permission macros
    records/         the one row-save path (check + save)
    imports/         the import pipeline, its job, history, undo, files
    rows-to-fix/     waiting rows, fixes, assign, comments, export
    http/            Elysia app composition (routes per feature)
    db/              Drizzle client, static schema, migrations
  web/               React + Vite app
```

Dependencies flow one way:
`imports → rows-to-fix → records → designs → db`. Both `imports` and `rows-to-fix`
also use `cells` and `access`. `cells` and `spreadsheet` depend on nothing in the app.

### 2.1 `spreadsheet` (pure): file bytes become source cells

```ts
openWorkbook(file: { name: string; bytes: Uint8Array }): Workbook
  // throws FileRefused('not-a-spreadsheet' | 'password-protected')

interface Workbook {
  sheets: SheetInfo[]                 // in file order
  read(sheet: string): SourceCell[][] // row-major; [0] is spreadsheet row 1
}
interface SheetInfo { name: string; hidden: boolean; filledRows: number }

type SourceCell =
  | { kind: 'blank' }
  | { kind: 'text'; text: string }                       // every CSV cell; text cells
  | { kind: 'number'; value: number; format: string; shown: string } // dates are numbers with a date format
  | { kind: 'boolean'; value: boolean }
  | { kind: 'error'; shown: string }                     // #N/A, #DIV/0!
  | { kind: 'no-saved-value' }                           // a formula saved without its value
```

What this module hides:
- SheetJS. It is the only module that imports `xlsx`.
- Sniffing the file's content against its extension. SheetJS reads a JPEG as a
  one-cell CSV (spike result), so the module checks the bytes itself: .xlsx is a ZIP,
  .xls is an OLE file, and a .csv must be text with no NUL bytes.
- Detecting an encrypted OLE container, which SheetJS reports as "File is
  password-protected".
- The 1900 and 1904 date systems.
- CSV read as text only, with CRLF and CR turned into `\n` (D80).
- Hidden and very-hidden sheets.
- Trailing empty formatted rows.

Formula cells reach callers only as their saved value. Callers never see SheetJS
types.

### 2.2 `cells` (pure): reading cell values and suggesting types

This is the `tables/reading-cell-values` spec in code: one reader per column type
behind one interface.

```ts
suggestColumn(cells: SourceCell[], defaults: ReadingDefaults): Suggestion
  // { type, why: string, settings }  first type in the spec's ordered list that ≥90% of
  // non-blank values fit; Long text rule; leading-zero rule; settings inferred from
  // the most common format (decimal places, currency, time shown to), date order, options.

readColumn(cells: SourceCell[], column: ColumnRule, ctx: ReadContext): ColumnReading
  // ColumnRule = { type, settings, isNew, keep: { spaces?, links?, phones?, spellingsApart? },
  //                percentReading?, dateOrder?, timeZone?, phoneCountry? }
  // ColumnReading = { values: Reading[]; settings: SettledSettings; notes: ColumnNote[] }
  // Reading = { blank: true } | { fits: true; value: Stored } | { fits: false; reason: Reason }

```

There is no separate single-value reader (review, optional point). A row to fix keeps
a `SourceCell` per table column: the file's own cell for untouched cells, and
`{ kind: 'text' }` for cells someone edited. Re-checking it runs `readColumn` over
those cells, with the import's settled settings. So typed values and file values are
read by exactly the same code.

- `ReadingDefaults` is the person's time zone, date order and country. It comes from
  their profile, or from their browser when the profile is empty. `access` resolves
  it.
- `ReadContext` adds a `LinkIndex`, which the `records` module supplies, so that a
  Link column can match on the key column and then on the display column.
- `Stored` is the canonical stored form for each type:
  - numbers are decimal strings;
  - a Date is `YYYY-MM-DD`, and a Date & time is an ISO instant to the millisecond;
  - Yes/No is a boolean;
  - a choice is the option's spelling, and Multiple choice is a list of them;
  - a link is a record id.
- `Reason` is structured: `{ code, column, value?, params }`. The text is made only in
  `shared/wording`.
- `ColumnNote` is what the review says was done to a column, for example "12 values
  had spaces around them; trimmed", "https:// added to 14 links", "6 phone numbers
  tidied", "chennai and Chennai merged as Chennai", "Times read as India Standard
  Time" or "2 decimal places, as most cells show". Each note carries the override it
  offers.

Why column-wise: date order, decimal places, currency and merged spellings are
decided per column (D79, 1c, 1g, 1j), so the reader needs the whole column. The same
`readColumn` runs for the preview and for the apply step, so they can't disagree.

Internally there is one small reader per type (text, number, percent, currency,
date, datetime, yes/no, choice, email, url, phone, link) and a format classifier for
Excel number formats (percent, currency symbol, decimal places, date or time parts).
These are internal seams, tested through `readColumn`.

Value rules worth stating (spike-checked):
- **Excel numbers** are taken to 15 significant digits with `toPrecision(15)`, then
  held exactly as decimal strings with decimal.js. So `0.1+0.2` is stored as `0.3`,
  and `1.23E-16` stays exact. Percent multiplies by 100 in decimal arithmetic, not
  floating point.
- **Text numbers** are parsed as decimals, never through a JS float, so text with
  more than 15 digits is still held exactly in Postgres `numeric`.
- **Excel dates**: serial × 86 400 000, rounded to the millisecond, gives a wall-clock
  time. That time is read in the chosen time zone with `@date-fns/tz` to get an
  instant. So 09:14:59.9999 becomes 09:15:00.000, and 09:45:07.250 is kept.
- **Phones** use libphonenumber-js. Spec question Q7 covers the Sri Lanka example.

### 2.3 `designs`: modules, tables, columns, the trash

```ts
getDesign(db, tableId): TableDesign      // columns, key, display, designVersion, trashedAt
createTable(tx, spec: NewTableSpec, actor): TableDesign
addColumns(tx, tableId, specs: ColumnSpec[], actor): TableDesign
changeColumn(tx, tableId, columnId, change: { addOption: string } | { type: 'long_text' }, actor)
trashTable(tx, tableId, actor); restoreTable(tx, tableId, actor); listTrash(db, actor)
lockTable(tx, tableId)                   // pg_advisory_xact_lock; see §6
physical(design): PgTable                // Drizzle table object built from metadata (used by records only)
```

This module hides:
- physical names and the DDL;
- the map from column type to SQL type;
- normalised unique indexes;
- `designVersion`, which is bumped on every change;
- the rule that a table name is unique within its module (case-insensitive, trashed
  tables excluded).

See §9 for how runtime tables are created safely.

### 2.4 `access`: who may do what

```ts
rightsOn(db, user, tableId): Rights            // { view, add, edit, changeColumns, own }
canCreateTablesIn(db, user, moduleId): boolean
readingDefaults(user, browserHints): ReadingDefaults
// Elysia plugin `accessPlugin`: macros
//   signedIn: true          -> resolves { user } or 401
//   admin: true             -> 403 unless app admin
//   table: 'view'|'add'|... -> resolves { table, rights } from params.tableId, 404 if no view, 403 if lacking
```

Rights are stored per grant as a set: view, add, edit, change columns and own (Q1,
decided). Each module also has a create-tables right, and an app admin has every
right. Viewer, Editor, Owner and Admin are presets of these.

### 2.5 `records`: the one row-save path

```ts
checkRows(db, target: { tableId } | { newTable: NewTableSpec }, intents: RowIntent[]): RowOutcome[]
  // used by the preview; reads only, writes nothing

saveRows(tx, tableId, intents: RowIntent[], actor, meta: { importId?, note? }): SavedOutcome[]
  // the caller already holds the table lock; checks every row again inside tx, writes
  // adds/updates with versions and history in internal batches of 1 000, and returns per
  // row: added | updated | unchanged | fix(problems, action, matchedRecordId)

type RowIntent = { ref: RowRef; action: 'add' | 'update' | 'add-or-update';
                   match?: { columnId }; values: Record<columnId, Reading> }
```

- **One check over the whole set.** `saveRows` is called once, with every intent of
  the import (review, point 3). The check keeps one seen-keys map over the whole set,
  so a key repeated at rows 3 and 1 500 is "is also in row 3" even though the two rows
  fall in different write batches. The writes are batched internally. A test covers
  2 001 rows with a repeat at rows 3 and 1 500.
- **The checker loads only what these rows name** (review, point 6). Before checking,
  it collects the normalised key and unique values the intents hold, and loads only
  the matching stored values and records:
  `where norm(c_k) = ANY($1)`. That is enough for "already exists", for matching an
  update, for detecting unchanged rows and for keeping a stored value under a blank
  cell. A 10-row fix doesn't read a 50 000-row table.
- **How an action resolves on every check.**
  - `add`: always an add; a key or unique value already stored is "already exists".
  - `update`: needs a match on the match column; blank is "is blank", and no match is
    "matches no row in <table>".
  - `add-or-update` ("Update matching rows and add the rest"): an update when the match
    value matches a stored record, otherwise an add. So a row planned as an add becomes
    an update if someone stored that key in between, and the reverse.

  The resolved action, and for an update the matched record id, are part of the
  outcome. A waiting row stores both and recomputes them on every re-check.
- **Only `rows-to-fix.saveIntoTable` calls `saveRows`** (§2.7), for imports and fixes
  alike.

`check` enforces the table's own rules, the same ones the grid will use:
- required (blank);
- key and unique (repeated in the batch: "is also in row <n>"; already in the table:
  "already exists");
- matching for an update ("matches no row in <table>", "is blank");
- unchanged detection;
- in an update, a blank cell keeps the stored value.

Values that didn't fit arrive as `Reading { fits: false }` and become problems as
they are.

The same function serves an import of 50 000 rows (in batches of 1 000 multi-row
`INSERT … RETURNING id`) and one row fixed by hand. One row is one INSERT or UPDATE of
all its cells, plus its history row, in the caller's transaction, so it is never half
saved. Unique indexes in Postgres back the in-memory check. If an index fires anyway,
that is a bug, so the transaction aborts rather than storing a wrong row.

### 2.6 `imports`: the pipeline

The callers never see the steps (parse → map → check → preview → apply). Inside,
`pipeline.ts` is the small interface (`prepare`, `columnReviews`, `previewOf`,
`PlanRefused`) over `prepare.ts` (parse, header, rows, intents), `columns.ts` (each
column's choice, then link indexes from the settled types, then the readings, in one
function), `mode.ts`, `views.ts` (pure) and the destination choice in
`destinations.ts`. Who may undo, download or run again is written once in `rules.ts`.

```ts
upload(file: File, actor): { fileId }                 // stored as a staged file (§8)
plan(choices: ImportChoices, actor, hints): ImportPlan // writes nothing
start(choices: ImportChoices, previewed: PreviewStamp, actor): { importId }
discardUpload(fileId, actor)                           // "I cancel"
get(importId, actor): ImportLine                       // status, progress, counts, summary, rights-dependent actions
list(scope: { tableId } | 'all', actor): ImportLine[]
undoWarning(importId, actor): UndoWarning; undo(importId, actor)
runAgain(importId, actor): { importId }
originalFile(importId, actor): { name, bytes }
```

`ImportChoices` is every choice the wizard can make, and every field is optional:
- sheet;
- header row, or no header;
- destination: a new table (module, name) or an existing table;
- per file column: map, skip or add, with name, type, required, unique, key, link,
  decimal places, currency, date order, time zone, phone country, percent reading and
  the "keep as written" overrides;
- mode and match column;
- the module the import started from.

`plan` fills each missing choice with the spec's default and returns it with its
reason (policy P: shown, overridable). It also filters what is offered by the actor's
rights. So one interface covers every "is chosen for me" scenario and every "I
change…" scenario.

`ImportPlan` holds the resolved choices, plus a view for each wizard step:
- `file`: sheets, chosen, hidden, over the limit;
- `header`: the first 10 rows, the chosen row, and what is left out;
- `destination`: chosen, ranked options, a name problem;
- `columns`: for a new table, type, reason, three samples, the fit count, values that
  don't fit, and notes;
- `mapping` and `mode`: for an existing table;
- `preview`: counts, grouped reasons, left-out rows, warnings, the button label, and
  whether typing is needed.

It also holds a `PreviewStamp` (`designVersion`, the counts) that `start` sends back.

**The job (`runImport`, internal).** It is a pg-boss worker on queue `import-run`,
and it runs in two phases (review, point 1).

*Phase A runs outside any transaction.* It is CPU work with nothing locked:
1. Load the stored file and the Import's stored choices (`import_columns`, with each
   column's settled reading settings).
2. Parse the file and run `cells.readColumn` for every column.
3. Build every row's `RowIntent`.

*Phase B is one transaction,* holding only what must be atomic:
1. `SET LOCAL lock_timeout = '5s'`.
2. Lock the destination: the table, or the module plus the new name.
3. Re-check the actor's rights. If they were lost, roll back and mark the line
   Interrupted with the reason (review, point 7).
4. Create the table and add columns (DDL).
5. Call `rowsToFix.saveIntoTable(tx, tableId, intents, actor, { importId })` once, with
   every intent. It checks every row against the table as it is now, writes in
   internal batches, holds the misfits and re-checks other waiting rows.
6. Write `added_records`.
7. Update the `imports` row (counts, status `done`). This is the transaction's last
   statement (§4).
8. Commit.

**Lock duration.** Measured in slice 7 (`FB_MEASURE=1 bun test test/technical/plan-speed.test.ts`,
local Postgres 17): a 50 000 × 20 import takes 11.8 s from Import to Done, and about 7.7 s
of that is phase B, from the first batch to the commit, with the lock held. The
expectation was 5 to 15 s. During that time other writers to the same table wait on the
advisory lock.

Some imports add a column to an existing table. `ALTER TABLE … ADD COLUMN` takes an
ACCESS EXCLUSIVE lock on `t_<id>` until the commit, so reads of that table's view also
wait for the import. Imports that add no column take only row locks, so readers carry
on. The 5 s `lock_timeout` means the ALTER fails, and the import is marked Interrupted,
rather than queueing behind a long reader and blocking every later reader behind it.

**Forced failure.** Tests and "Try it" use an injected
`ImportFaults { failAfterRow?: number; failOnceAfterRow?: number; afterBatch?(done: number): Promise<void> }`.
It has two adapters:
- none in production;
- a test or dev adapter: tests pause on `afterBatch`. The `FB_FAIL_IMPORT_AFTER_ROW` dev
  setting sets `failAfterRow` (every import fails). `FB_FAIL_IMPORT_ONCE_AFTER_ROW` sets
  `failOnceAfterRow` (the first import to reach that row fails, so Run again can finish
  it; the browser test uses it).

**Start enforces what the preview showed** (review, point 11).
- `start` re-plans from the same choices. Rights must still allow the import, and every
  mapped column and the destination must still exist ("That column isn't in <table>
  any more."). A changed design version is not refused (Q25, refined in slice 7): the
  scenario "The table changed after the preview" expects the import to go ahead. The
  line stores the client's `PreviewStamp` (`previewedToFix`), and the history line says
  "<n> more rows went to Rows to fix because the table changed after the preview". The
  stamp is the client's, not recomputed, because recomputing it at start would already
  see the new design.
- More than 1 000 updates requires `confirmedCount` to equal the update count. This is
  checked on the server, not only in the dialog.
- The resolved time zone, country, date order, percent reading and keep-as-written
  overrides are stored per column in `import_columns`. So Run again, and every later
  re-check of a waiting row, read the file the same way.

Run again re-plans from the stored file and the stored `import_columns` against the
table as it is now. It runs on the same Import line, so the line goes from
"Interrupted" to "Importing" to "Done".

### 2.7 `rows-to-fix`

```ts
list(tableId, filter: { importId?, problem?, assignee?, status? }, actor): RowsToFixView
edit(rowId, { cells: Record<columnId, string>, version }, actor): RowToFixView // re-read, re-check, save when it fits
applyFix(tableId, { problem, fix: 'round' | 'add-option' | { fill: string | 'default' } | 'make-long-text',
                    rowIds?: number[] }, actor): { saved: number; stillOpen: number }
discard(rowIds, reason, actor); assign(rowIds, userId | null, actor); assignees(tableId, actor)
comment(rowId, body, actor)
exportList(tableId, filter, actor): { name, bytes }   // .xlsx, current values
// the one save path into a table, used by imports and by every fix (review, point 5):
saveIntoTable(tx, tableId, intents: RowIntent[], actor, meta: { importId } | { fixing: rowToFixIds }): SaveResult
discardForUndo(tx, importId)
```

`saveIntoTable` is the only caller of `records.saveRows`. In one call it:
1. saves the intents (`records.saveRows`);
2. holds the misfits. From an import they become new waiting rows. From a fix, the
   waiting row stays open with its recomputed problems, action and matched record;
3. marks fixed waiting rows added or updated, and records them in `added_records`
   under their import when they were added;
4. re-checks the other open waiting rows of the table that hold a key, unique or link
   value the save just stored (Q12). This is what makes row 9 change from "is also in
   row 3" to "already exists".

**What a waiting row holds** (review, point 4). It keeps a `SourceCell` per table
column: the file's own cell for untouched cells, and `{ kind: 'text', text }` for cells
someone edited. It also keeps the original file cells (keyed by file column, for the
hover and the one-import export), its import, its action and its matched record.
Every check, whether after an edit, a group fix or a re-check triggered by another
save, re-reads all of its cells with `cells.readColumn`. It uses the table's current
column design together with that import's settled reading settings (date order, time
zone, phone country, percent reading, keep-as-written), then recomputes the problems
and resolves the action as in §2.5. Stored problems are therefore always the result of
the latest check, never patched.

### 2.8 `shared`: wording and display (pure, used by both sides)

- `wording.ts` holds every quoted sentence in the spec, as small functions. Examples:
  `previewCounts({ added, updated, unchanged, toFix })`,
  `reason(r: Reason): string`, `groupedReason(code, column, n)`,
  `historyStatus(line)`, `undoWarning(w)`. Tests assert on these exact strings, and
  the server stores problems structured, never as text.
- `display.ts` renders a stored value the way the column shows it: decimal places,
  currency symbol and grouping, percent, the viewer's date order and time zone, and
  "time shown to". This covers the "Shown" column of the value tables.

### 2.9 `http`: Elysia composition

One Elysia instance per feature: `authRoutes`, `designRoutes`, `recordRoutes`,
`importRoutes`, `rowsToFixRoutes`, `adminRoutes`. Each is a thin controller. It
validates input with `t`, requires access with macros, and calls one module function.
`app.ts` composes them with `.use()` and exports `type App` for Eden Treaty. Domain
errors (`NotFound`, `Forbidden`, `Conflict`, `Refused`, which carries a wording
message) are registered with `.error()`, and one `.onError` maps them to statuses. The
modules throw domain errors rather than return `status()`, because the pg-boss job
calls them too, with no HTTP context. This is a deliberate departure from the Elysia
MVC note, recorded in FRAMEWORK-USAGE.md.

## 3. Parsing files

- **Library:** SheetJS Community Edition 0.20.3. The vendor's CDN tarball is kept in
  the repo as `vendor/xlsx-0.20.3.tgz` and installed from there, so a fresh clone
  doesn't depend on the CDN. The npm registry copy stops at 0.18.5. It is the only maintained JS
  library that reads both .xlsx and legacy .xls (BIFF8). It also gives each cell's held
  value (`v`), number format (`z`), shown text (`w`) and formula (`f`). ExcelJS reads
  .xlsx only.
- **Read options:** `cellNF`, `cellText` and `cellFormula` on, `cellDates` off. Dates
  are read from the serial number by our code, so we control the time zone and the
  millisecond rounding. `XLSX.SSF.parse_date_code` was checked and rejected: it cuts
  to whole seconds, so 09:14:59.9999 comes back as 09:14:59 plus a fraction.
- **CSV:** read with `raw: true`, so every value is text. "00042" stays "00042", and
  the text rules apply ("the text 42" → 42).
- **Spike results** (scratch run, 2026-10-02; script in `spikes/xlsx-cells.ts`):

| Cell written | .xlsx read back | .xls read back |
|---|---|---|
| 0.125, `0.0%` | `v 0.125, z 0.0%, w 12.5%` | same |
| 1234.5, `"₹"#,##0.00` | `w ₹1,234.50` | same |
| 12.345, `0.00` | `v 12.345, w 12.35` | same |
| 42, `00000` | `w 00042` | same |
| =0.1+0.2 | `v 0.30000000000000004, w 0.3` | same |
| formula saved without a value | `t e`, `f B2*2`, no `v` | not writable by SheetJS |
| #N/A | `t e, w #N/A` | same |
| 14/06/2024 09:45:07.250 | serial; we compute 09:45:07.250 | same |
| 01/03/2026 09:14:59.9999 | serial; we compute 09:15:00.000 | same |
| hidden sheet "Archive" | `Hidden: 1` | same |
| xlsx encrypted with officecrypto-tool | throws "File is password-protected" | n/a |
| JPEG bytes | **read as a one-cell sheet**: we sniff instead | n/a |

- **Test files** are generated in code by the tests themselves (tasks.md): SheetJS
  writes .xlsx and .xls, and `officecrypto-tool` (a dev dependency) encrypts a real
  .xlsx for the password scenario.
- **Parse cost:** the wizard calls `plan` after each choice. The parsed grid of a
  staged file is kept in a small in-process LRU (3 entries), keyed by file id and
  sheet. The job never relies on the cache. It re-reads the stored bytes.

## 4. How a 50,000-row import runs

1. **Upload.** `POST /api/imports/files` (multipart, `t.File`, up to 50 MB; see Q21).
   The file is stored as a staged file.
2. **Plan.** `POST /api/imports/plan` is called after each choice. It reads the
   sheet, settles each column, runs `records.checkRows` over every row and returns the
   plan. It is CPU-bound apart from one keyed read. Slice 7 measures it on 50 000 × 20
   cells. If it takes over 300 ms from the cache, it moves to a Bun Worker so it can't
   stall other requests. **Measured in slice 7** (local, 50 000 × 20): a warm plan is
   140–200 ms, a rename 150 ms, a type change 155 ms, so it stays on the main thread.
   Getting there took two changes. First, per-column suggestions and readings are
   remembered per parsed grid (`remember` in `columns.ts`): a column's reading depends
   only on its rule and the defaults, and link columns are read afresh. Second, a cache
   hit checks only the file's owner and name and never re-fetches its bytes. The cold
   path is not under 300 ms: the upload (parse) plus the first plan take about 5 s, of
   which the first plan is about 2 s, and both block the event loop. That is once per
   file. Moving the parse and first plan to a Bun Worker is the next step if that matters.
3. **Start.** `POST /api/imports` re-plans on the server from the same choices (the
   client's counts are never trusted) and checks rights. Then, in one transaction, it
   inserts the Import line (`importing`), its `import_progress` row (0 of n) and its
   `import_columns`, attaches the file, and enqueues the job with
   `boss.send(..., { db: fromDrizzle(tx, sql) })`. The line and its job exist together
   or not at all. Every import, even 40 rows, goes this way: one path.
4. **Run.** The job runs in the same Bun process. Its queue has:
   - `retryLimit: 0` (Interrupted is shown to the person, never retried silently);
   - `heartbeatSeconds: 10` (pg-boss's minimum), which detects a dead process within
     about 10 s plus the monitor interval. The monitor interval is set to 10 s;
   - `expireInSeconds: 3600`. This is an upper bound well above the 5 to 15 s
     expected for 50 000 rows, for a slow machine or a long lock wait, and the
     heartbeat catches dead workers far sooner;
   - `deadLetter: 'import-interrupted'`;
   - `groupConcurrency: 1` per destination table, so imports into one table queue
     politely. Correctness comes from the lock (§6).
5. **Progress** (review, point 2). Inside the transaction, nothing is visible to
   others.
   - After each batch of 1 000 rows the job writes `import_progress(import_id, done,
     total, started_at, updated_at)` through a separate pool connection, outside the
     transaction. The import transaction never touches `import_progress`, and it
     updates the `imports` row only as its last statement. So no progress write can
     wait on a lock the import itself holds.
   - Run again resets the progress row to 0 and clears `started_at`.
   - A test pauses a 3-batch import after its first batch (`ImportFaults.afterBatch`)
     and sees "1,000 of 2,500 imported".
   - The browser polls `GET /api/imports/:id` every 500 ms with TanStack Query
     (`refetchInterval` while `importing`) and shows "<n> of 50,000 imported". Before
     the job starts, `started_at` is blank and the line shows "Queued". When the line
     leaves `importing`, the table, Imports and Rows to fix queries are invalidated.
6. **Closing the browser** changes nothing. The job is server-side, and the summary is
   on the history line, which is the same endpoint.
7. **Done.** The status `done` and the final counts are written inside the import
   transaction, so a line that says Done always matches the data.
8. **Interrupted.** If the handler throws, the transaction rolls back and pg-boss
   fails the job. If the process dies, the heartbeat lapses and pg-boss's monitor fails
   the job after the restart. Either way the job is copied to `import-interrupted`,
   whose worker sets the line to `interrupted`. That is one path for both failures
   (spike: a failing job reached the dead-letter worker on Bun).
   - A test kills the worker process mid-import, starts a new one and expects
     Interrupted (review, point 9).
   - **Known dead at once** (slice 7). pg-boss's heartbeat path only acts after a
     restart and its monitor interval. So the job also writes a liveness tick
     (`import_progress.updated_at`, every 2 s, outside the transaction). The history line
     shows a running import whose tick is older than 10 s as Interrupted, "The server
     stopped during the import. Nothing was saved.". A sweep in every server process
     (every 5 s, and before Run again) records it. The kill test sees Interrupted in
     under 20 s with no restart. The dead-letter path stays as a backstop.
   - **Attempts.** `imports.attempt` (migration 0005) is carried in the job's data. A
     late dead-letter message, a stale job, or a worker that wakes after it was swept
     only touches its own attempt. The final Done update is guarded by status and
     attempt; if it matches nothing, the transaction rolls back. So Interrupted always
     means nothing was saved, and Run again can't import twice.
   - On SIGTERM the server stops accepting requests and calls
     `boss.stop({ graceful: true })`. A running import is allowed to finish, up to a
     timeout. After that the process exits, the transaction rolls back, and the
     heartbeat path marks the line Interrupted.

Rejected: running the import inside the HTTP request (a closed browser or a proxy
timeout would cut it); server-sent events for progress (the state lives in the
database anyway, and a reopened page must recover from it); BullMQ (needs Redis);
Graphile Worker (it has no dead-letter queue, and it releases a crashed worker's job
only after a 4-hour lock timeout; pg-boss documents Bun support and has both).

## 5. Transactions

- **An interrupted import leaves nothing.** Table creation, added columns, every
  record, its history, `added_records`, every row to fix and the final counts are
  written in one Postgres transaction. Postgres DDL is transactional (spike: `CREATE
  TABLE` and an insert, then a thrown error, left `to_regclass('t_1')` null). The
  Import line itself is created before, in the start transaction, because the history
  must show "Interrupted".
- **A row is never half saved.** A row is one statement plus its history row in the
  same transaction. In Rows to fix, saving the record and marking the waiting row
  added or updated are one transaction.
- **Undo** runs in one transaction under the table lock. It deletes the import's
  added records (including those later added from its Rows to fix, which are also in
  `added_records`), discards its open waiting rows with "import undone", trashes a
  table the import created, and marks the line undone.
- **Preview writes nothing**, not even a sequence value (spike: the id sequence is
  unchanged after a planning read). That is the "I cancel" scenario. Cancel also
  deletes the staged file.
- **Timeouts.** Sessions use `TimeZone=UTC`, and timeouts are set per transaction
  kind (review, point 7):
  - The import transaction has `lock_timeout = 5s` and no short statement timeout.
  - Request transactions (fixes, undo, design changes) have `lock_timeout = 3s`. A
    request that times out waiting on a table lock held by a running import is mapped
    to Conflict, with "An import into <table> is running; try again in a moment."

## 6. Versions and concurrency

- **Records** carry `_version`. It is bumped on every update, and each version has a
  `record_history` row (who, when, what changed, a note such as "rounded from 3.5",
  and the import). Unchanged rows are not written and keep their version.
- **Designs** carry `design_version`, bumped by every column or table change.
- **The table changed after the preview.** `start` stores the preview's stamp
  (`design_version`, the to-fix count). The job re-checks every row against the table
  as it is at apply time: its design and its data, under the lock. Rows that no longer
  fit go to Rows to fix. When more rows go there than the preview said, the summary
  adds "<n> more rows went to Rows to fix because the table changed after the
  preview". Q10 covers the other direction.
- **Two people importing at once.** Each table has a transaction-scoped advisory lock
  (`pg_advisory_xact_lock(<namespace>, table_id)`). It is taken by import apply, undo,
  Rows to fix saves and design changes. Applies to one table are serial. The second
  one waits, then re-checks against what the first committed. So a key the first one
  added is "already exists" in Add mode, or an update in "update and add the rest"
  mode. Two new-table imports with the same name lock `(module, lower(name))`, and a
  partial unique index backs that up (Q14).
- **Two people fixing at once.** `rows_to_fix.version` is checked on every edit
  (`UPDATE … WHERE id = $1 AND version = $2`). The loser gets a conflict and the
  latest row, never a silent overwrite (Q13). Two different waiting rows with the same
  key are serialised by the table lock. The second save sees "already exists".
- **Stale replies in the browser.** Each plan request is a TanStack Query keyed by
  the full choices. Only the newest key's answer is shown, so a late reply can't
  replace a newer one. After every mutation, the affected queries are invalidated.
- **Record ids.** They come from each runtime table's identity column. The preview
  never consumes one.

## 7. Permissions at every entry point

- **HTTP:** every `/api` route except Better Auth's sits in a guard with
  `signedIn: true`. Everything that belongs to a table is nested under
  `/api/tables/:tableId/…`, so the `table: '<right>'` macro guards it (review, point
  8). The macro answers 404 when the person can't view the table, so its existence
  doesn't leak. A nested id (an import, a waiting row, a record) is looked up *with*
  the table id, so an id from another table is a 404. The app Imports page uses
  `admin: true`.

Entry points and the right each needs (planned; updated as slices land):

| Entry point | Right |
|---|---|
| `/api/auth/*` (Better Auth) | none |
| `GET /api/me`, `PATCH /api/me/settings` | signed in |
| `GET /api/modules`, `GET /api/modules/:moduleId/tables` | signed in; lists only tables with view |
| `POST /api/imports/files`, `DELETE /api/imports/files/:fileId` | signed in; a staged file belongs to its uploader |
| `POST /api/imports/plan`, `POST /api/imports` | signed in; by content: create tables in the module, add, edit, change columns |
| `GET /api/imports/destinations?q=` | signed in; lists only tables with add or edit |
| `GET /api/imports/:importId` (progress) | the importer, an admin, or view on its table |
| `POST /api/imports/:importId/run-again` | the importer or an admin, plus the rights the import needs (re-checked) |
| `GET /api/tables/:tableId`, `…/records`, `…/records/:recordId` | view |
| `GET /api/tables/:tableId/imports` | view |
| `GET /api/tables/:tableId/imports/:importId/file` | edit (Q2) |
| `GET`, `POST /api/tables/:tableId/imports/:importId/undo` | the importer, the table's owner, or an admin |
| `GET /api/tables/:tableId/rows-to-fix`, `…/export`, `POST …/:rowId/comments` | view |
| `PATCH /api/tables/:tableId/rows-to-fix/:rowId`, `POST …/fixes` | the right for each row's action (Q3); change columns for column fixes |
| `POST …/rows-to-fix/discard`, `…/assign`, `GET …/assignees` | add or edit |
| `GET /api/assigned-to-me` | signed in; only rows of tables they can fix |
| `GET`, `PUT /api/tables/:tableId/grants`, `POST /api/tables/:tableId/remove` | own |
| `GET /api/trash`, `POST /api/trash/:tableId/restore` | own (lists only their own) or admin |
| `GET /api/admin/imports` | admin |
- **Modules re-check by content.** `imports.plan` offers only:
  - destinations the person can add to or edit;
  - modules where they can create tables;
  - the modes their rights allow;
  - "Add as a new column" only with `changeColumns`.

  `imports.start` validates the choices against the same rights and never trusts the
  client. The job checks rights again when it runs.
- **Rows to fix:**
  - viewers see the list and can comment;
  - fixing, discarding and being an assignee need add or edit rights (Q3);
  - group fixes that change a column need `changeColumns`.
- **History:**
  - the Imports tab needs view;
  - "Download file" needs add or edit (Q2);
  - Undo needs the person who ran the import, the table's owner, or an admin.
- **One rights function** (`access.rightsOn`) feeds both what is offered and what is
  enforced, so the UI and the API can't disagree.

## 8. Where original files are stored

In Postgres: `stored_files(id, name, mime, size, sha256, bytes bytea, uploaded_by,
uploaded_at, kept)`. An upload is a staged file (`kept = false`). Starting an import
sets `kept = true` and links it from the Import line forever. A table removal doesn't
touch it, and "Download file" returns the bytes exactly as uploaded, checked by
sha256. A staged file is deleted on cancel, or by a pg-boss cron schedule after 24
hours.

Why the database rather than disk or S3: the file joins the import transaction, it is
backed up with the data, it outlives any table, and there is nothing else to run. At
up to 50 MB per import, this volume is comfortable for Postgres. Bun's built-in S3
client is the move if files grow or the app runs on several machines.

## 9. Creating runtime tables and columns safely

- **No user text in identifiers.** Tables are `t_<tableId>` and columns `c_<columnId>`,
  built with Drizzle's `sql.identifier`. Names people see live only in metadata. So a
  column called `t`, `id` or `"; drop table` is harmless (an earlier build broke on a
  column named `t`).
- **A closed type map.** The SQL type comes from a fixed map:

| Type | SQL type |
|---|---|
| Text, Long text, Email, URL, Phone, Single choice | `text` |
| Whole number, Number, Currency, Percent | `numeric` (exact; decimal strings both ways) |
| Date | `date` |
| Date & time | `timestamptz(3)` |
| Yes/No | `boolean` |
| Multiple choice | `text[]` |
| Link | `bigint` references `t_<other>(id)` |

  Defaults are bound values, never spliced SQL.
- **System columns** on every runtime table: `id bigint generated always as identity`,
  `_version`, `_created_by`, `_created_at`, `_updated_by`, `_updated_at`.
- **Key and unique columns** get a unique index on the normalised value,
  `fb_norm(c_n)`, matching the "ignoring letter case and spaces" rule (Q18). A key
  column is also `NOT NULL` in the database. Waiting rows live in `rows_to_fix`, not in
  the table, so a blank key never needs to be stored there.
- **One normalisation** (review, point 12). `shared/normalise.ts` is the TypeScript
  function. `fb_norm(text)`, an immutable SQL function created by a migration, is its
  twin. Indexes, `= ANY($1)` lookups and in-memory maps all use one or the other, and a
  test runs both over the same tricky inputs (mixed case, tabs, non-breaking spaces,
  Turkish İ, an empty string) and expects equal results.
- **Links** are `bigint references t_<other>(id) ON DELETE RESTRICT` (review, point
  10). Undoing an import, or trashing a table, that would break links is refused with
  "<n> rows of <table> link to rows this import added." (provisional wording). Trashing
  is a soft delete, so only a permanent removal would hit the foreign key. The check
  is made by the app first, and the foreign key is the backstop.
- **Always inside a transaction, under the table lock,** with `design_version` bumped
  in the same transaction.
- **drizzle-kit never sees runtime tables:** `tablesFilter: ['!t_*']` and
  `schemaFilter: ['public']`. The `pgboss` schema is also excluded.
- **Queries on runtime tables** go through a Drizzle `pgTable` object built from
  metadata (`designs.physical`). All values are parameter-bound (spike: dynamic
  `pgTable` insert and returning with numeric, `timestamptz(3)`, date and `text[]`
  round-tripped exactly).

## 10. The foundation, only as far as Import needs it

- **Sign-in and users:** Better Auth, email and password, through its Drizzle
  adapter, mounted in Elysia. The admin plugin provides the app admin role. Profile
  settings (time zone, date order, country) are `additionalFields` on the user, and
  each falls back to the browser's when blank.
- **Rights:** `table_grants(table_id, user_id, rights)` and
  `module_grants(module_id, user_id, can_create_tables)`. The creator of a table is
  its owner. Owners and admins manage grants on a small Access tab. Seed data creates
  Siraj (admin), Sam and Asha.
- **Modules, tables, columns:**
  - `modules`;
  - `tables` (name, module, key column, display column, owner, `design_version`,
    trashed at and by);
  - `columns` (name, position, type, required, unique, default, settings: decimal
    places, currency, options, link table, time shown to).
- **Records:** runtime tables, plus `record_history` and `comments`. The table view
  (rows, paged 100 at a time) is read-only. A record panel shows its values, history
  and comments (Q23).
- **Trash:** a trashed table is hidden everywhere and listed on the Trash page with
  Restore. Its Imports keep their lines, marked "table removed".
- **Import tables:** `imports`, `import_columns`, `added_records` and `rows_to_fix`,
  as in data-model.md, plus `import_progress` (§4).
  - Extra fields on `imports`: `previewed_design_version`, `previewed_to_fix`,
    `started_from_module_id` and `interrupted_reason`.
  - `import_columns` also stores each column's settled reading settings: time zone,
    country, date order, percent reading and keep-as-written.
  - `rows_to_fix` also has `version`, `current_cells` (a `SourceCell` per table
    column), `resolved_action` and `matched_record`.

## 11. The browser app

- React 19 + Vite, TanStack Router (typed search params carry the Rows to fix
  filters), TanStack Query for server state, and an Eden Treaty client typed from
  `type App`.
- **UI kit:** shadcn/ui on Tailwind CSS v4 (Radix primitives). The parts used:
  - Card, RadioGroup, Select, Command for the table search, Input, Checkbox;
  - Badge for the fit counts;
  - HoverCard for the "original value" hover;
  - Tabs for Rows, Imports and Rows to fix (23);
  - Table built on TanStack Table;
  - AlertDialog for Undo and for typing 1200;
  - Progress, and Sonner for toasts.

  Light and dark themes, with every status colour checked against 4.5:1 contrast.
- **Wizard screens** follow the prototype: File (sheet choice, only with several
  sheets) → Header row → Destination → Columns (new table), or Map and mode (existing
  table) → Preview → Importing / Summary. The wizard's state is the `ImportChoices`
  object in the URL's search state, so Back, Forward and refresh keep it.
- **Dev:** Vite's dev server proxies `/api` to Elysia. **Production:**
  `@elysiajs/static` serves `dist/` from the same Bun process.

## 12. Testing

- **The loop:** `bun test`, test-first, one vertical slice at a time. Test names are
  scenario names exactly: `describe('<Requirement>')` and `test('<Scenario>')`.
  Table-driven scenarios ("Each Percent case") get one test per row inside a describe
  of the same name.
- **API and module tests** call the Elysia app over HTTP through Eden Treaty: the test
  server listens on a free local port (`treaty(<its address>)`), signed in as users the
  tests create. It used to be in-process (`treaty(app)`), but Elysia's in-process
  `app.handle` takes another path than a listening server, and a 500 hid there (F23). A preload creates one throwaway database
  per run (`fb2_elysia_t_<run>`), migrates it, and drops it when the run ends. Tests
  create their own modules and tables, so they don't depend on each other.
- **Background jobs run for real** against the test database. A helper waits for an
  Import line to leave `importing`. The forced failure uses the `ImportFaults`
  adapter.
- **Browser tests** use Playwright, with one spec per slice's "Try it". It starts the
  app on a free port with its own throwaway database.
- **Traceability:** `bun run trace` lists every scenario in `openspec/changes/…/specs`
  and every test title, and fails on a scenario with no test, or a test that names no
  scenario.
- **Probes from the start** (brief §6). Each one is a test, not a manual check:
  - two concurrent imports into one table;
  - a column made required between preview and import;
  - a failure after row 5 000 of 10 000;
  - real Excel cells (percent, currency, milliseconds, formulas, errors);
  - a process killed mid-import (heartbeat → Interrupted);
  - 2 001 rows with a key repeated at rows 3 and 1 500;
  - progress seen mid-way through a 3-batch import;
  - the TS and SQL normalisation agreeing.

## 13. Decisions this design depends on

D77, D78, D79, D80 and D81 from the evaluation's DECISIONS.md, plus the owner's
import decisions (2026-10-01) as written into the spec. Where the spec is silent, the
proposal in `docs/spec-questions.md` is what gets built until answered.

## 14. Changes after the design review (2026-10-02, Fable: approve with changes)

Folded in above:
1. Phase A (parse, read, intents) runs outside the transaction, and the job has a
   `lock_timeout` (§2.6, §5).
2. Progress goes to `import_progress`, and `imports` is touched last (§4).
3. `saveRows` is called once over the whole set (§2.5).
4. Waiting rows hold a `SourceCell` per table column and are re-read with their
   import's settings; the add-or-update action is resolved on every check
   (§2.5, §2.7).
5. `saveIntoTable` is the one save path (§2.7).
6. The checker loads only the keys these rows name (§2.5).
7. Blocked-request wording, and the job's rights re-check outcome (§2.6, §5).
8. Routes nest under the table, with an entry-point table (§7).
9. A kill-and-restart test, graceful SIGTERM, and expiry justified (§4).
10. Links use RESTRICT (§9).
11. Start enforces the typed count, stale choices and stored settings (§2.6).
12. One normalisation, with a TS/SQL test (§9).

Optional points taken:
- SheetJS vendored;
- `readTyped` merged into `readColumn`;
- the key column `NOT NULL`;
- a Queued state;
- query invalidation;
- a Bun Worker for plan if measured above 300 ms;

Optional points declined:
- `SSF.parse_date_code` truncates to whole seconds (§3).
- Eden-typed error responses per route: every error body is `{ message }`, which the
  browser's `unwrap` reads; declaring it on each route would add no information.

## 15. After checkpoint 1 (verifier: NOT YET at 1c58e8d)

Fixed, each with a test that failed first (`test/technical/bad-input.test.ts`):
- F1: an unknown or someone else's staged file is a 404.
- F2: ids are bounded integers; any unexpected error is a generic 500 with no SQL.
- F3: an empty upload says "This file is empty."
- F4: unknown types are refused by the schema; a link needs its table.
- F5, F9: time zones, phone countries and currencies are validated.
- F6: clashing names are caught on the review, and a failed job always gives a reason.
- F7: blank names are refused.
- F8: interrupted lines always have a reason; heartbeat and monitor are 10 s.
- F10: validation errors carry a message.
- F11: the race wording follows Q14, with an "Import into …" offer.
- F12: a preview writes nothing, now tested.

Tightened:
- The job and Rows to fix re-read with the import's stored reading defaults
  (`imports.reading_defaults`), never UTC.
- `plan` and `start` share one `evaluate`.
- Counts come from the rows written (RETURNING is checked).
- The job reads the stored bytes, never the wizard's cache, which is now least
  recently used.
- Staged uploads are removed hourly after 24 hours.
- A test walks every route for sign-in.

## 16. Built beyond the spec

Things no scenario describes, built because the foundation or a scenario needs them:

- **Foundation and access**
  - Sign-in page; profile settings page (time zone, date order, country); seed script
    with three people.
  - Read-only table view with 100-row pages; link values shown as their record's
    display value.
  - Deep links survive a reload (SPA fallback in production).
- **The wizard and import progress**
  - The wizard's state in the URL.
  - "Queued" before an import's job starts (Q26).
  - Every override on the review shows its way back ("Spellings kept apart" / "Merge
    them", and so on).
- **Rows to fix**
  - "Fits now" with Save, for a waiting row a re-check cleared (Q11).
  - Hovering an edited cell shows the file's original value.
  - The export's file name is "<table> - rows to fix.xlsx".
- **Slices 5–7**
  - "Remove table" on a table, and a Trash page with Restore, so slice 6's "table
    removed" lines and undo into the trash can be tried.
  - An import whose worker is known dead shows as Interrupted at once (§4), rather than
    after a restart.
  - Run again goes back to "Queued" until its job starts (Q26).
  - `FB_FAIL_IMPORT_ONCE_AFTER_ROW`, and the opt-in speed test.
- **Housekeeping:** staged uploads are removed after 24 hours.
- **Messages** (provisional wording, none quoted by the spec):
  - upload and plan refusals: "This file is empty.", "Give the table a name.", "Give
    every column a name.", "Two columns are called <Name>. Give each column its own
    name.", "\"<x>\" isn't a time zone / a country / a currency.", "Choose the table
    <column> links to.", "You can't create tables in any module.", "You can't import
    into this table.";
  - stale or concurrent work: "That column isn't in <table> any more." (Q25,
    refined), "Someone else changed this row while you were editing it.
    Your change wasn't saved." (Q13), "An import into <table> is running; try again in
    a moment." (Q27);
  - interrupted imports: "The import stopped before it finished. Nothing was
    saved.", "The server stopped during the import. Nothing was saved.";
  - generic responses: "Check the request: <field> <problem>.", "Something went
    wrong on our side. Nothing was changed; try again."

## 17. Slices 5–7 and checkpoint 2

- **Existing tables (slice 5).** The Map and mode step maps file columns to table
  columns by name ("ignoring letter case and spaces"), or adds or skips them. The mode
  is offered by rights and matchability, with the reason for the default. A table with
  no key asks which unique column to match on. `records.checkRows`/`saveRows` gained
  update and add-or-update: a blank cell keeps the stored value, unchanged rows are
  counted, and a unique clash is checked against every record but the matched one.
  History records from → to. More than 1 000 updates needs the count typed (checked by
  `start`).
- **History and undo (slice 6).** Lines per table and an admin-only Imports page.
  Download needs the edit right (Q2). Undo removes a new table into the trash, or only
  the added records; it is refused when links would break (Q27).
- **Rights, people, large files (slice 7).** Destinations, modes and "Add as a new
  column" follow the rights (who-can-import). Rows to fix gained assignment (only to
  people who can fix), a person filter, comments for anyone who can view, and
  Assigned to me. Then known-dead and attempts (§4) and the plan and lock measurements
  (§4, §2.6). Automations (7.3) wait for the coordinator.
- **Checkpoint 2 (F15–F21).** Profile settings validate time zone and country, and
  stored bad values fall back. A formula stub saved without a value (openpyxl) reads
  as "has no saved value". A stale Rows-to-fix edit is a 409. Records added from Rows
  to fix carry their import. Coerced path and query values get named, friendly
  validation messages. Fill all offers the column's default. The plan names the
  column choices an existing table ignored.

## 18. After the final checkpoint (verifier: NOT YET at f525ed4, F22–F31)

Each with a test that failed first (`test/technical/checkpoint-3.test.ts` unless named):
- **F22:** a file column mapped by name onto an existing link column is read as a link.
  The cause was two halves of `pipeline.ts` disagreeing: link indexes came from the
  request's choices, mapped columns took their type from the table. Now `columns.ts`
  settles every column first and builds link indexes from the settled types. A new
  "Link to…" column needs the right to view the linked table; a mapped one links where
  its table already links.
- **F23:** a non-numeric path id is a 422 with a sentence. On a listening server
  Elysia's validation error carries a value whose conversion to text throws, and the
  throw escaped `onError`. The message now compares only plain values, and `onError`
  can't throw (it falls back to a plain 422 or the generic 500). Tests now run over
  HTTP. A test walks every id route with `abc` and `1.5`.
- **F24:** a table in the trash that links to an import's added rows refuses the undo,
  and is named "(in the trash)".
- **F25 (Q33):** an update keeps the stored spelling of its match column; such rows are
  unchanged; an unmatched update row resolves as an update.
- **F26:** a line shown as stopped offers Run again at once, and `settled` keeps the
  open line page polling until the stored status is final.
- **F27:** counts of one say "row".
- **F28:** a fix's `code` must be a known reason.
- **F29:** sabotages S2 (case-sensitive keys), S5 (undo despite links), S9 (no attempt
  guard) and S14 (no owner in the undo rule) each fail a test now; checked by breaking
  the code and restoring it.
- **F30:** the run's database is dropped without force, after closing our pools and
  ending only our own backends. A still-busy database is left for the next run's
  clean-up, with a warning, so a passing run exits 0.
- **F31:** the undo, download and run-again rules are in `rules.ts`, and the rule codes
  and problem order (Q31) in `shared/wording.ts`, each once.
- **The pipeline split** (see §2.6), keeping the same interface.
- **V8 (coordinator, decision 1f):** a date's display, day/month order included, follows
  the cell's format, not the viewer's own order. The format classifier reads the order
  (day/month, month/day, year/month/day); a new date column keeps the most common as
  `dateShownAs`, and text dates the order they were read in. Display falls back to the
  viewer's order only for a column with none.
- **V10 (scenario "Fixing while an import runs"):** a Rows-to-fix save waits up to 3 s for
  the table's lock and is saved as soon as the import lets go; after that it answers 423
  "An import into <table> is running; try again in a moment.", and the page keeps the
  edit (a stale row's 409 still shows the row as it now is). The wait lives once in
  `designs.inTableTransaction`. Undo uses it too: undo during an import was a 500.

## 19. Spec sync to v2-rewrite 80c8cec (V1–V11), F32, F33

- **The spec** in `openspec/` is v2-rewrite's 80c8cec (194 scenarios). Every scenario has a test
  named after it, except the three Automations scenarios (7.3, still waiting) and "An .xls
  file, where .xls isn't read", which `scripts/trace.ts` lists as not applicable: this build
  reads .xls with SheetJS (V9 revised).
- **Behaviour the new spec changed:**
  - a column of formulas with no saved values is Text ("No saved values");
  - mostly numbers is Whole number or Number;
  - each suggestion shows the spec's reason, and "Chosen by you" once changed;
  - a renamed column that clashes is saved as " (2)" with a note, and names over 100
    characters are refused in the spec's words;
  - the display column is shown and changeable (migration 0007 stores it on the import);
  - a mapped column that's gone refuses start and Run again ("<column> no longer exists in
    <table>; start a new import."). The preview stamp carries the mapped columns: without
    them, a gone column would quietly become skipped;
  - a column added by hand (`POST /api/tables/:tableId/columns`, change-columns right) waits
    for the table and is refused while an import runs;
  - Rows to fix:
    - anyone who can add or edit records edits a waiting row, and saving needs the right for
      its action ("Editing isn't enough to add");
    - a stale save names who saved the row (migration 0006 `rows_to_fix.updated_by`);
    - assignment needs every right the rows need (V11);
  - uploads over 50 MB are refused in the spec's words;
  - format notes drop "as most cells show" once changed; Date & time columns get "Shown to
    the minute, as most cells show" with Change;
  - a null character doesn't fit;
  - numbers, whole numbers and percentages get thousands separators;
  - an import's summary leaves out zero counts;
  - undo warnings name people in the order they changed rows.
- **F32:** when the sweep marks a line stopped, it fails the line's pg-boss job (each import
  stores its current job id; migration 0008). Run again and later imports into the table then
  start at once, instead of waiting about 61 s for pg-boss's heartbeat check.
- **F33:** a browser test shows the page keeping my edit after a 423.
