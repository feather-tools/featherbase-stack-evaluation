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

readTyped(text: string, column: SettledColumn, ctx: ReadContext): Reading
  // one value typed in Rows to fix; same readers, settings already settled
```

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

Rights are stored per grant as a set. The named roles (viewer, editor, column-changer,
owner) are presets of that set. Spec question Q1 explains why: the spec has people
who can add but not edit, and the reverse. An app admin has every right.

### 2.5 `records`: the one row-save path

```ts
openChecker(db, target: { tableId } | { newTable: NewTableSpec }): Promise<Checker>
interface Checker { check(intents: RowIntent[]): RowOutcome[] }   // pure after open; used by the preview

saveRows(tx, tableId, intents: RowIntent[], actor, meta: { importId?, note? }): SavedOutcome[]
  // locks the table, reopens a fresh checker inside tx, checks every row again,
  // writes adds/updates with versions and history, returns per row: added | updated |
  // unchanged | fix(problems, action, matchedRecordId)

type RowIntent = { rowNumber: number; action: 'add' | 'update' | 'add-or-update';
                   match?: { columnId }; values: Record<columnId, Reading> }
```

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

The callers never see the steps (parse → map → check → preview → apply).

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

**The job (`runImport`, internal).** It is a pg-boss worker on queue `import-run`:
1. Open one transaction.
2. Lock the destination: the table, or the module plus the new name.
3. Re-check the actor's rights.
4. Re-read the stored file with the stored choices.
5. Create the table and add columns (DDL).
6. Call `records.saveRows` in batches, which re-checks every row against the table
   as it is now.
7. Hold the misfits with `rowsToFix.hold`.
8. Write `added_records`.
9. Set the counts and status `done`.
10. Commit.

Progress is written by a separate connection (§4). The forced failure for tests and
for "Try it" is an injected `ImportFaults { failAfterRow?: number }`. It has two
adapters: none in production, and a fault in tests and the `FB_FAIL_IMPORT_AFTER_ROW`
dev setting.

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
// used by imports, inside its transaction:
hold(tx, tableId, importId, misfits); recheckAfterSave(tx, tableId, saved); discardForUndo(tx, importId)
```

A fix re-reads each edited cell with `cells.readTyped` and saves through
`records.saveRows` with the row's remembered action and the import's match column.
For an update, the matched record is found again on every re-check. After any save
into a table, `recheckAfterSave` re-checks the waiting rows that hold the same key,
unique or link value. This is what makes row 9 change from "is also in row 3" to
"already exists" (spec question Q12).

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

- **Library:** SheetJS Community Edition 0.20.3, installed from the vendor's CDN
  tarball, because the npm registry copy stops at 0.18.5. It is the only maintained JS
  library that reads both .xlsx and legacy .xls (BIFF8). It also gives each cell's held
  value (`v`), number format (`z`), shown text (`w`) and formula (`f`). ExcelJS reads
  .xlsx only.
- **Read options:** `cellNF`, `cellText` and `cellFormula` on, `cellDates` off. Dates
  are read from the serial number by our code, so we control the time zone and the
  millisecond rounding.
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
   sheet, settles each column, runs `records.openChecker(...).check(...)` over every
   row and returns the plan. For 50 000 rows it is CPU only, and roughly 1 to 2 s on
   the first call and well under 1 s from the cache.
3. **Start.** `POST /api/imports` re-plans on the server from the same choices (the
   client's counts are never trusted) and checks rights. Then, in one transaction, it
   inserts the Import line (`importing`, `progress_total = n`) and its
   `import_columns`, attaches the file, and enqueues the job with
   `boss.send(..., { db: fromDrizzle(tx, sql) })`. The line and its job exist together
   or not at all. Every import, even 40 rows, goes this way: one path.
4. **Run.** The job runs in the same Bun process. Its queue has:
   - `retryLimit: 0` (Interrupted is shown to the person, never retried silently);
   - `heartbeatSeconds: 15`;
   - `expireInSeconds: 3600`;
   - `deadLetter: 'import-interrupted'`;
   - `groupConcurrency: 1` per destination table, so imports into one table queue
     politely. Correctness comes from the lock (§6).
5. **Progress.** Inside the transaction, nothing is visible to others. So after each
   batch of 1 000 rows the job sets `imports.progress_done` through a separate pool
   connection outside the transaction. The browser polls `GET /api/imports/:id` every
   500 ms with TanStack Query (`refetchInterval` while `importing`) and shows
   "<n> of 50,000 imported".
6. **Closing the browser** changes nothing. The job is server-side, and the summary is
   on the history line, which is the same endpoint.
7. **Done.** The status `done` and the final counts are written inside the import
   transaction, so a line that says Done always matches the data.
8. **Interrupted.** If the handler throws, the transaction rolls back and pg-boss
   fails the job. If the process dies, the heartbeat lapses and pg-boss's monitor fails
   the job after the restart. Either way the job is copied to `import-interrupted`,
   whose worker sets the line to `interrupted`. That is one path for both failures
   (spike: a failing job reached the dead-letter worker on Bun).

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
- Sessions use `TimeZone=UTC`, with `statement_timeout` and `lock_timeout` set per
  transaction kind. The import transaction gets a long statement timeout, and requests
  get short ones.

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
  `signedIn: true`. Table routes use the `table: '<right>'` macro, which answers 404
  when the person can't view the table, so its existence doesn't leak. The app Imports
  page uses `admin: true`.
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
- **Key and unique columns** get a unique index on the normalised value:
  `lower(regexp_replace(c_n, '\s', '', 'g'))`, matching the "ignoring letter case and
  spaces" rule (Q18). A key column is also `NOT NULL`, enforced by the app, because a
  waiting row may hold a blank key.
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
  as in data-model.md. The extra fields are `progress_done`, `progress_total`,
  `previewed_design_version`, `previewed_to_fix`, `started_from_module_id`, and
  `version` on `rows_to_fix`.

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
- **API and module tests** call the Elysia app in-process through Eden Treaty
  (`treaty(app)`), signed in as seeded users. A preload creates one throwaway database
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
- **Probes from the start** (brief §6): two concurrent imports into one table; a
  column made required between preview and import; a failure after row 5 000 of
  10 000; real Excel cells (percent, currency, milliseconds, formulas, errors); and a
  process killed mid-import (heartbeat → Interrupted). Each one is a test, not a
  manual check.

## 13. Decisions this design depends on

D77, D78, D79, D80 and D81 from the evaluation's DECISIONS.md, plus the owner's
import decisions (2026-10-01) as written into the spec. Where the spec is silent, the
proposal in `docs/spec-questions.md` is what gets built until answered.
