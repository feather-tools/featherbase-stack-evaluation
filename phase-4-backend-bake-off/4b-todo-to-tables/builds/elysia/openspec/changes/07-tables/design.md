# Design

## Context

Change 07 lets a business user create real database tables (on screen, from
a pasted header row, or from an Excel/CSV file) and work in them like a
spreadsheet, with forms, comments, history, filters and export. Every table
gets an API described in the published OpenAPI document. It sits beside
todos and projects (untouched); change 10 moves the product onto it.

Nothing is merged from the paused framework branch (`claude/elysia-06`).
Two of its ideas are reused: build a table's schema at runtime from
metadata, and let schema changes only ever add or convert, never silently
drop. Its approach of mounting a new Elysia plugin per resource after
`listen` is **not** reused. Elysia can add routes while running but cannot
replace or remove them, and here columns change all the time. See
"Per-table API" below.

## The field-type registry (one place)

`src/shared/field-types.ts` is used by both server and browser. It has one
entry per v1 type:

| Type (UI word) | PostgreSQL | Stored/API value | Validation and parse (import, paste, typed) | Grid editor | Form control | Filter operators | Export (.xlsx / .csv) |
|---|---|---|---|---|---|---|---|
| Text | `text` | string | any single line; trimmed | inline input, typing replaces | Input | is, is not, contains, doesn't contain, is empty, is not empty | text |
| Long text | `text` | string | anything | textarea popover (Enter commits, Shift+Enter new line) | Textarea | contains, doesn't contain, is empty, is not empty | text |
| Number | `numeric` | JSON number, at most 15 significant digits (more is refused, never rounded) | `1,234.5`, `12,34,567`, `1,5` (comma decimal when unambiguous), `(12)` → -12; not `n/a`, and not text a number would read differently: a leading `+`, digits in space-separated groups, leading zeros | right-aligned input | number Input | =, ≠, <, ≤, >, ≥, is empty, is not empty | number |
| Whole number | `bigint` | number | integers within ±2⁵³; `1,200` ok, `1.5` no; the same refusals as Number | as Number | as Number | as Number | number |
| Currency | `numeric(18,2)` | JSON number, 2 decimals | as Number, a currency symbol allowed (₹ $ € £ Rs.), at most 2 decimal places: more is refused and kept flagged, never rounded (D77) | as Number, symbol shown | Input with symbol prefix | as Number | number, currency format |
| Percent | `numeric` | JSON number | `12`, `12%`, `12.5 %` (the value is 12) | as Number, `%` shown | Input with `%` suffix | as Number | number with `%` (as 0.12, format `0.00%`) |
| Yes/No | `boolean` | boolean | yes/no, y/n, true/false, 1/0, ✓ | checkbox, Space toggles | Switch | is yes, is no | TRUE/FALSE / Yes, No |
| Date | `date` | `YYYY-MM-DD` | ISO, `DD/MM/YYYY`, `DD-MM-YYYY`, `D Mon YYYY`, Excel serial numbers; a time of day other than midnight is refused (D77) | date input | date Input | is, before, after, on or before, on or after, is empty, is not empty | date cell, `dd-mmm-yyyy` / ISO |
| Date & time | `timestamptz` | ISO instant | ISO, `DD/MM/YYYY HH:mm`, Excel date-times; text without a zone is the clock in the viewer's (or the import's) time zone | datetime-local input | datetime-local Input | as Date | date-time cell / ISO |
| Single choice | `text` + `CHECK (value IN options)` | string | exact option (case-insensitive match to its spelling) | searchable pill list (Command) | pill list, or radio group when ≤5 options | is, is not, is any of, is empty, is not empty | text |
| Multiple choice | `text[]` + `CHECK (value <@ options)` | string[] | `a, b; c` split on comma or semicolon; each an option | searchable multi-select | multi-select | has any of, has all of, is empty, is not empty | `a, b` |
| Email | `text` + `CHECK (~ email pattern)` | string | one `x@y.z` address | input; shows as a mailto link | email Input | is, contains, is empty, is not empty | text |
| Phone | `text` + `CHECK (~ phone pattern)` | string | digits with `+ - ( ) .` and spaces, 5–20 digits | input | tel Input | is, contains, is empty, is not empty | text |
| URL | `text` + `CHECK (~ '^https?://')` | string | `http(s)://…` (a bare `example.com` gets `https://`) | input; shows as a link | url Input | is, contains, is empty, is not empty | text |
| Link to another table | `bigint` + `FOREIGN KEY … ON DELETE RESTRICT` | record id (number) | a record's id, or its title (matched in the target table) | record picker (searches the title column) | record picker | is, is empty, is not empty | the linked record's title |
| Attachment | no column: rows in `record_files` | count | form only in v1 | read-only count; opens the form | file drop zone + list | has files, has no files | file names |

Each entry is a small object: `label`, `icon`, `pg(settings)` (the
column's SQL type and CHECK expression), `parse(raw, settings) → {ok, value}
| {ok: false, reason}` (one parser for typed, pasted and imported values),
`format(value)` (display and CSV), `excel(value)` (an .xlsx cell), `json`
(the OpenAPI schema), `operators`, and the grid editor and form control. The
editors are React components registered in `src/web/tables/editors.tsx`,
keyed by the same type names. `tsc` checks that every type has one, so
the registry can't grow a type the browser can't edit.

Inference (`inferType(values)`) lives in the same file. It picks the
narrowest type that fits most values: Yes/No, Whole number, Number,
Currency, Percent, Date, Date & time, Email, URL, Phone, then Single choice
when there are ≤12 distinct values in ≥20 rows, else Text (Long text when
a value has a line break or 250+ characters). Codes with leading zeros stay
Text. It reports how many values don't fit the suggestion.

## Where a value that doesn't fit is kept

"Never lose or silently change a value" rules out writing `NULL` where a
bad value was typed, pasted, imported or left behind by a retype. Every
table has a system column `flagged_values jsonb` holding
`{ "<column id>": "<the raw text>" }`. The typed column holds `NULL`, the
grid and form show the raw text flagged ("Doesn't fit Whole number"), and
fixing the cell clears the flag. Other tools see a proper typed column plus
the flagged text. The keys are column ids, so renaming a column needs no
data change.

- **Required** is a real constraint that accepts a flagged value:
  `CHECK (col IS NOT NULL OR flagged_values ? '<id>')`, and the server
  refuses a missing value with 422 before the database does.
- **Unique** is a real `UNIQUE` constraint; a duplicate is 422
  "<column> must be unique: '<value>' is already used".

## Modules, tables and schema changes

- **Metadata** is in the public schema, through Drizzle migration 0005:
  - `table_modules (id, name unique, schema_name unique)`;
  - `data_tables (id, module_id, name, db_name, title_column_id, created_at/by)`,
    unique per module on both name and db name;
  - `data_columns (id, table_id, name, db_name, type, required, unique,
    default_value, description, settings jsonb, position)`;
  - `record_comments`, `record_history (table_id, record_id, user_id, at,
    action, changes jsonb)`, `record_files`, `view_settings (user_id,
    table_id, settings jsonb)`.
- **A module is a PostgreSQL schema** named from the module: "Purchasing" →
  `purchasing`; names clashing with `public`, `drizzle`, `pg_*` or
  `information_schema` get `_module` appended. **A table is a real table**
  in it: `purchasing.suppliers`. It has the system columns `id bigint
  identity`, `created_at`, `created_by`, `modified_at`, `modified_by`
  (foreign keys to `users`), `version integer` and `flagged_values jsonb`,
  then one real column per field (`rating bigint`, `active boolean`, …).
  Database names are made from the names (lower-case, underscores, unique
  within the table, never a system name).
- **Every schema change is one operation**, never a "replace the table
  definition":
  - `add column`, `rename column`, `move column`, `change type`, `remove column`;
  - `change settings` (required, unique, default, options, link target).

  Each runs in **one transaction**, holding a transaction-scoped advisory
  lock on the table, and changes the DDL and the metadata together.
  PostgreSQL DDL is transactional, so a failure leaves both as they were.
- **Rehearsals** are the same operations with `dryRun: true`. They run the
  same code inside a transaction that is rolled back, and report what would
  happen:
  - **Change type:** each current value is parsed with the new type's
    parser (flagged values included, so a retype can also fix them). The
    rehearsal answers `{ converts, flags: [{ recordId, title, value }] }`.
    Applying it writes converted values into a new column, moves
    non-converting values into `flagged_values`, drops the old column and
    renames the new one, all in one transaction. The user cancels or
    applies with "keep them flagged"; nothing is discarded.
  - **Remove column:** the rehearsal says how many records have a value
    (and names the column); applying needs `confirm: "<column name>"`.
  - **Make required or unique:** the rehearsal lists the records that would
    break it (empty values, duplicates), and applying is refused while any
    exist.
  - **Add a required column** to a table with records needs a default.
- **Only ever the table's own schema** is touched. Names in DDL come from
  metadata as identifiers (`sql.identifier`), never from request text, and
  types come from the registry.

## Per-table API and the published document

- One generic set of Elysia routes serves every table:
  - `GET /api/data/:module/:table` (filter, sort, search, `limit` and
    `offset`, with a total count);
  - `POST /api/data/:module/:table`;
  - `GET`, `PATCH` and `DELETE /api/data/:module/:table/:id`.

  `:module` and `:table` are the schema and table db names.
- Elysia validates the **shape** of each request with TypeBox (`values` and
  `flagged` are objects, `version` an integer, `requestId` a UUID). Each
  **value** is then checked by the registry's `parse` for its column: the
  same function that parses typed, pasted and imported values, so the API
  can never accept what the grid refuses. Required and unique are also
  enforced by the table's own constraints. Errors come back in the usual
  `{error}` shape: 422 names the column and the reason, and 409 carries
  `current` for a stale save. (The first draft planned a per-table TypeBox
  schema compiled with `TypeCompiler`; a second validator beside the parser
  would only have duplicated it.)
- Per-table routes mounted with `app.use()` were rejected. They would give
  Elysia's own validation per table, but a column rename or retype would
  leave the old route and schema in place: Elysia has no route removal.
- **The OpenAPI document lists each table as concrete paths.** Examples:
  `/api/data/purchasing/suppliers` and `/api/data/purchasing/suppliers/{id}`,
  with components `PurchasingSuppliers` (a record), `…Values`, `…Input`
  (a new record) and `…Changes` (a PATCH), built from the registry's
  `jsonSchema`.
  The generic routes are hidden from the document. The existing
  document-repair hook adds the table paths from metadata on each request, so
  the document follows every schema change at once. It is still validated as
  OpenAPI 3.1 by the tests.
- **Writes carry `version`.** `PATCH` with an old version is a 409 with the
  current record (the saves-never-overwrite rule). A write can also send
  `flagged: { column: raw }` to keep a value that doesn't fit; the browser
  does this for bad pasted or typed values.
- **Every write** also records history (which values changed, from what to
  what) in the same transaction.
- **Management routes** (not per table):
  - `/api/tables` (list, create);
  - `/api/tables/:id` (read metadata);
  - `/api/tables/:id/columns` and `/api/tables/:id/columns/:columnId` (the
    change operations, with `dryRun`);
  - `/api/tables/:id/import` (`dryRun`; add, or update matching on a column);
  - `/api/tables/:id/rows/:rowId/activity` (comments and history);
  - `/api/tables/:id/view` (my view settings);
  - `/api/tables/:id/rows/:rowId/files`.

## Grid library: TanStack Table (headless) with a DOM grid

The research compared Glide Data Grid, AG Grid and TanStack Table.

- **Glide Data Grid** has the most spreadsheet behaviour built in (range
  selection, copy/paste, add-row line). But it draws on a canvas: cells are
  not DOM elements, so screen readers, `getByRole` tests and shadcn editors
  inside cells all go through its workarounds. Its theme is a separate
  object, so it can't reuse the Tailwind/dark variables. Its current release
  (6.0.3) declares React 16–18, and this app is on React 19. It also has no
  undo.
- **AG Grid Community** lacks range selection, clipboard, fill and Excel
  export (all Enterprise, paid), and sorting or filtering clears its undo.
- **Chosen: TanStack Table v8** for column state (visibility, order, sizing,
  resizing), `@tanstack/react-virtual` for rendering only the visible rows,
  and a **DOM grid following the WAI-ARIA grid pattern**:
  - `role="grid"`, with `row`, `columnheader`, `rowheader` and `gridcell`;
  - one roving `tabindex`, and arrow keys move the active cell.

  The editors are the same shadcn controls the form uses, drawn from the
  registry. Every cell is a real element with an accessible name, so the
  keyboard contract is tested the way a screen-reader user would work.
- **Hand-rolled on top, with #259's lessons as rules:**
  - the keyboard model: arrows; Tab and Shift+Tab; Enter and F2 to edit;
    typing to replace; Escape to cancel; Space on a checkbox; Space or Enter
    on a row number to open the form;
  - range selection (Shift+arrows, Shift+click, drag);
  - copy and paste as TSV, to and from Excel;
  - an undo stack of my own edits, which survives sorting and filtering;
  - an add-row line.

  The #259 rules:
  - **A save carries the version I loaded**, never one re-fetched before
    saving.
  - **An edit is committed when its editor closes for any reason** (Enter,
    Tab, a click elsewhere, the row scrolling away), in the cell's own
    cleanup.
  - **Saves for one record queue one after another**, so versions chain and
    replies can't arrive out of order.
  - **Every type has its own editor.**
  - **The keyboard contract is tested** in the browser suite.
- **A new row** is a draft until its required cells have values. Then it is
  created (with a request id, so a retry can't duplicate it). A paste past
  the last row asks "Add N rows?" first.
- **Conflicts:** a 409 marks the cell with both values ("Sam: 4 · You: 5")
  and offers Keep mine (saves again on the current version) or Keep theirs.

## Grid toolbar, forms and activity

- **Filter** (conditions ANDed; operators from the registry), **Sort** (any
  number of levels), **Hide fields**, **search**, the row count, **Export**
  and **Import**. Columns resize by dragging a header edge, or with the
  keyboard from the header menu, and move by the header menu (Move left /
  Move right) or by dragging.
- **The arrangement** (filters, sorts, hidden and ordered columns, widths)
  is saved per person per table (`view_settings`) and restored on the next
  visit.
- **Filtering, sorting and search run on the server** (the API does the
  same for any client). The grid loads the matching rows in pages of 500 as
  you scroll.
- **The form** is a shadcn Sheet with one registry form control per column:
  - inline errors from the server's 422s;
  - the read-only system fields;
  - a merged timeline: "Called about delays" by name and time, and "Sam
    changed Rating 5 → 4".

  The same Sheet, empty, creates a record.
- **Import (browser side):** SheetJS reads .xlsx, .xls and .csv in the
  browser. The user chooses the sheet (hidden sheets are marked) and the
  header row (the first row with mostly filled text cells, changeable).
  Inference comes from the shared registry.
- **Import (server side):** the rows go to `/api/tables/:id/import`
  (a new table is created first by the designer), which dry-runs or imports:
  - it parses every cell with the registry;
  - it reports failed rows by their spreadsheet row number with the reason;
  - it imports the good rows in batches, all in one transaction;
  - in Update mode it matches on a column, and blank cells leave existing
    values alone.

  The failed rows are downloaded as .xlsx, built in the browser.
- **Export** builds .xlsx or .csv in the browser from the current view: the
  same server query with the grid's filters, sort and visible columns. Cells
  are formatted by type through the registry's `excel` and `format`.

## What the frameworks give, and what is hand-rolled

| Capability | Provided by | Hand-rolled |
|---|---|---|
| API routes, auth, 4xx mapping | Elysia (routes, `auth` macro, `onError`) | — |
| Per-table validation | Elysia/TypeBox for the request shape; PostgreSQL constraints | each value parsed by the registry |
| Per-table API document | `@elysiajs/openapi` for the static API | per-table paths/components added from metadata |
| Metadata tables, migrations | Drizzle schema + drizzle-kit migration 0005 | — |
| Real tables, DDL, dynamic queries | Drizzle `sql`, `sql.identifier`, transactions | the DDL and the query builder over metadata |
| Safe schema changes | PostgreSQL transactional DDL, advisory locks | rehearsal, conversion, flagging |
| Grid column state | TanStack Table v8 | — |
| Row virtualisation | TanStack Virtual | — |
| Grid keyboard, selection, clipboard, undo | — | all of it |
| Editors, popovers, form, dialogs | shadcn/ui (Radix) | per-type composition |
| Excel/CSV read and write | SheetJS Community Edition | sheet, header row and mapping UI |
| Type inference and parsing | — | the registry |

## Trade-offs

- **Generic routes, not per-table routes.** Elysia's per-route validation
  and document generation don't cover tables that change while the app
  runs, so validation and the document entries for tables are generated by
  the app, from the same registry.
- **Flagged values live in a JSON column.** Other tools see `NULL` in the
  typed column and must look at `flagged_values` for the kept text; the
  price of never dropping a value while keeping real column types.
- **Import runs in one transaction per request.** A very large file is one
  long transaction. v1 limits an import to 50,000 rows.
- **Record-level versions.** Any change to a record since I loaded it
  refuses my cell save, even in another column, as the spec says. The
  conflict view shows my cell's value against theirs, so choosing is quick.
- **No table rename or module move** in v1 (the spec doesn't ask for them).

## Late decisions

- **Eden without date parsing.** Eden Treaty turns any date-like string in a
  response into a `Date`, including a Text cell that happens to read like a
  date. The tables client uses `treaty<App>(origin, { parseDate: false })`;
  dates stay ISO text and the registry formats them.
- **Dates exported as Excel day numbers.** A `Date` handed to SheetJS is
  shifted by the browser's time zone; writing the day number with an
  `dd-mmm-yyyy` format keeps 12/03/2019 as 12/03/2019 everywhere.
- **SheetJS loads on demand** (a dynamic import), so the grid doesn't carry
  it until someone imports or exports. It is installed from the SheetJS CDN
  tarball, pinned to 0.20.3 in the lockfile; the npm copy is years old.

## Decisions from verification (2026-09-29)

The verifier found values changed without a word (F1, F2, F3, F6), focus lost
(F4), a 500 (F5) and a contrast failure (F7). What was decided:

- **Numbers never rewrite or round (F1, F6).** Every type's `parse` is the
  one gate for typed, pasted, imported, retyped and API values, so the fix is
  there. Text a number would read differently doesn't fit a number type: a
  leading `+`, digits in space-separated groups (so `1 234,5` is no longer
  read), leading zeros. Phone numbers are therefore suggested as Phone, and
  the review's "N of M don't fit" counts them honestly. More than 15
  significant digits is refused rather than rounded: kept flagged in the
  grid, 422 in the API. Storing Number as exact strings, as the first draft
  of this document said, was not done: the API would carry numbers as
  strings, and business figures past 15 digits are rare. An Excel cell is
  read at its own 15 digits.
- **Export writes a flagged value as typed (F2),** as text, in both formats.
- **Pickers own their keys (F3).** A choice or link picker opens on the
  current value (a flagged choice is offered as "Keep “…”"), keeps its Enter
  from reaching the grid, and treats keys typed before it has focus as its
  search. A refocus queued by an earlier click now yields to an editor opened
  since; that race was also why typed letters joined the old value.
- **Focus returns to the form's opener (F4):** the row number, New record, or
  the grid's active cell. Closing with unsaved changes asks: Keep editing or
  Discard changes (the form can't flag a new record's bad value the way the
  grid does, so asking covers both cases).
- **NUL is refused at the door (F5):** one hook on the table routes checks
  path, query, body and parsed filter JSON; PostgreSQL can't store it.
- **Contrast (F7):** chips use grey 700 (300 in dark), as change 06's pills.
  The tables axe scan now runs in light and dark, with the upload review.
- **Date & time on the viewer's clock.** The registry reads and shows
  date-times in a display zone: the browser's own; the server, which has no
  viewer, uses UTC and labels it. Imports and list queries send the
  browser's zone (`timeZone`), so a zone-less value is read where it was
  written and "is" a day follows the viewer's calendar. On the way this
  fixed a silent change: SheetJS gives date cells as local `Date`s, which
  were sent as UTC instants, so east of Greenwich an Excel date landed a day
  early. Date cells now travel as the clock Excel shows.
- **Choice colours and descriptions** are set in the designer and on the
  Columns page. Options keep their colour when the list is retyped.
- **Cancel on a retype rehearsal** puts the saved type back in the picker.
- **The grid is `aria-busy` while its records load;** the tests wait for it.

## Decisions from the re-check (2026-09-29)

- **JSON numbers are read as sent (F6).** JSON.parse rounds a literal to
  about 15 significant digits before any check can see it. The table
  routes parse bodies with `exactJson`: a literal with more digits is kept
  as its text, so the column's type decides: 9007199254740991 fits a Whole
  number exactly and is saved; 0.12345678901234567 is refused. Excel's own
  numbers are doubles, so the browser sends them at Excel's 15 digits.
- **D77: a value a type can't hold exactly is kept flagged.** Currency with
  more than 2 decimals, a Date with a time of day, a Date & time finer than
  milliseconds: refused by `parse`, so flagged in the grid, a failed row on
  import, and 422 in the API. Nothing rounds any more.
- **Excel times to the nearest second (F8).** A day's fraction isn't exact in
  binary (09:15 is stored as 09:14:59.999…); the browser and the server
  round it to the nearest second.
- **NUL in a table's address (F5)** is checked on the raw path: on a
  listening server the hook can see route params still encoded.
- **`timeZone` is in the published document** for each table's list.
- **Keyboard:** dialogs opened from state return focus where it was (Keep
  editing, Cancel on a rehearsal, the remove dialog). A new type always
  shows its rehearsal, even when everything converts ("All 3 values will
  convert"). A double-click on Add row adds one row and keeps its editor.
  Undoing a paste removes the rows it added.

## Decisions from the third check (2026-09-29)

- **A value's JSON shape must match its type (F9).** Every registry `parse`
  is wrapped by one shape check: an object or a list is refused for every
  type except Multiple choice, which takes a flat list. So nothing becomes
  "[object Object]", "a,b" or a flattened list; each is a 422 naming the
  column. A JSON number with an exponent is kept as its text and written
  out exactly; a number that overflows, underflows to 0 or goes subnormal
  is refused.
- **A write's body is a JSON object,** and so are its `values` and
  `flagged`. Checked in Elysia's `transform` hook, before the schema, since
  an error thrown inside a body parser is reported as a parse error.
- **Size.** Text holds at most 10,000 characters, and Long text 1,000,000.
  A request declared over 64 MB is a 413 with a message, and a body sent
  without its length (chunked) is a 411: its size can't be checked first,
  and Bun 1.3.9 was seen to stall at full CPU reading large chunked bodies,
  even in a bare `Bun.serve`. Bun's own limit (128 MB) is only a backstop.

- **D78: exports keep exact values.** CSV writes every digit a number has
  (at most 15 significant, never an exponent: 1e-20 is
  0.00000000000000000001). An .xlsx cell stores the exact value and only its
  format rounds the display. A percentage is divided by 100 on the decimal
  text, since 0.000000001 / 100 in floating point is 1.0000000000000001e-11.
  Underflow (1e-400) is refused by the shared parser, so it is flagged
  whether typed, pasted, entered in the form or imported.

## Decisions from the fourth check (2026-09-29)

- **An export re-imported into its table changes nothing (F10).** CSV
  holds plain exact values: numbers with no currency symbol, grouping or %,
  a percentage as the percentage (12.345, not 0.12345), and a date and time
  with its seconds (and milliseconds) when it has any. Symbols and grouping
  belong only to .xlsx cell formats. Tests re-import both formats for
  every type and expect "0 to update".
- **Read what the sheet shows.** A cell Excel shows as 12.5% (value 0.125,
  format `0.0%`) arrives as "12.5%", which Percent reads as 12.5. A CSV
  file is read with SheetJS's `raw`: its cells stay text exactly as
  written, for each column's parser to read. Without it, SheetJS turned
  00042 into 42 and 12/03/2019 into 3 December.
- **Excel's own limits.** An .xlsx date-time keeps its seconds; Excel's
  fraction of a day isn't exact, so milliseconds don't survive an .xlsx
  round trip (CSV keeps them). A whole number past Excel's 15 digits is
  written as a text cell, so it stays exact.
- **A new table and its rows are one step (F11).** `POST /api/tables` takes
  `import` (rows, row numbers, and which file column fills each column) and
  imports in the same transaction, so a table is never left empty by a
  failed import. The designer shows the 50,000-row limit before anything
  is made, and holds its button while it runs.
- **Underflow, the last form (F12):** a plain literal with a non-zero digit
  that parses to 0 (or subnormal) is kept as text, so it's refused.
- **Text limits count characters** (code points), not UTF-16 units.

## Built beyond the spec

- A request id on grid-created rows, so a retried add can't duplicate.
  Polish.
- Excel serial dates and comma-decimal numbers in the parser. Polish.
- The "Doesn't fit" reason shown on a flagged cell. Polish.
