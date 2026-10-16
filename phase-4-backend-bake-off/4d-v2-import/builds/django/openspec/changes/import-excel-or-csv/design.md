# Design: import from Excel or CSV (Django build)

How this change is built on Django. The behaviour is set by the three specs
in `specs/tables/` and the owner's decisions (V1–V17); this file covers only
*how*. Every framework and library choice, and everything hand-rolled, is
also listed in `FRAMEWORK-USAGE.md` at the repository root. Open questions
are in `docs/spec-questions.md`.

Facts this design depends on were checked in a throwaway spike (since
deleted). They are marked **[checked]**. The design review of 77d25cf
(`DESIGN-REVIEW.md`, items 1–29) is folded in; items are cited as **[R<n>]**.
§17 lists which slice applies each item that waits for its slice.

## 1. Stack and versions

| Part | Choice | Why |
|---|---|---|
| Language | Python 3.14, managed with `uv`, versions pinned in `uv.lock` | Given |
| Framework | **Django 6.1** (6.1.2) | See below |
| API | **Django Ninja 1.7** | See §3 |
| Jobs | **Procrastinate 3.10** (Postgres only) | See §6 |
| Database driver | psycopg 3.3 | Django's recommended Postgres driver |
| Spreadsheets | openpyxl 3.1 (.xlsx), `csv` (.csv); **.xls is refused** (V17) | See §5 |
| Phones | `phonenumbers` (Google's libphonenumber) | The standard; gives "valid for the country" and the international layout |
| Front end | React 19, Vite, TanStack Router and Query, Tailwind CSS v4, shadcn/ui | Given |
| Typed client | `openapi-typescript` + `openapi-fetch` + `openapi-react-query`, generated from Ninja's OpenAPI | See §3 |
| Tests | pytest + pytest-django; Playwright (TypeScript) for the browser | See §13 |

**Django 6.1, not 5.2 LTS.** Both run on Python 3.14. 6.1 is the current
stable release (August 2026), officially supports 3.14, and is supported to
December 2027; 5.2 LTS lasts to April 2028. Nothing is deployed, so the
longer LTS window buys nothing now, while starting on 6.x makes the move to
the next LTS (6.2, due April 2027) a minor-version bump instead of a major
one. 6.x also brings the `django.tasks` API; it is **not** used, because
core ships only development backends (`ImmediateBackend`, `DummyBackend`)
and the separate database backend (`django-tasks-db`) is beta and doesn't
declare 6.1 support.

## 2. The module map

One Django project, `featherbase`, with four apps. Each app owns its fixed
tables (ORM models and migrations) and exposes a few deep modules. Callers
use only the interfaces below; everything else is private to the app.

```
accounts/        users, profile settings, sign-in, the Viewer
tables/          modules, tables, columns, rights, records, history, comments, trash
  values/        reading and showing cell values, one reader per type   (deep)
  keys.py        normalise_key, the one key rule (Python and SQL)
  rights.py      who may do what                                        (deep)
  schema.py      creating and changing tables and columns               (deep)
  records.py     the one row-save path                                  (deep)
  locks.py       advisory locks and the lock order
imports/         uploads, imports, history, undo, the import job
  spreadsheet/   files into rows of cells; .xlsx and .csv adapters      (deep)
  pipeline.py    parse → map → check → preview → apply                  (deep)
  history.py     history lines, liveness, download, undo, run again
rows_to_fix/     waiting rows, fixes, assign, comments, export
web/             the React app
```

### 2.1 `tables.values`: reading and showing a value

One interface for "read this cell into this column", whatever the type. The
rules of `tables/reading-cell-values` live here and only here.

```python
read(cell: Cell, column: ColumnSpec, reading: Reading) -> Fits | DoesntFit
show_value(value, column: ColumnSpec, viewer: Viewer) -> str
show(values: Sequence[Row], columns: Sequence[ColumnSpec], viewer: Viewer, labels: LinkLabels) -> list[list[str]]   # with links, slice 3
suggest(cells: Sequence[Cell], viewer: Viewer) -> Suggestion
```

- `Cell` is the normalised cell every file adapter produces: `kind` (blank,
  text, number, boolean, datetime, time, duration, error,
  formula_without_value), `value`, and `format` (an `ExcelFormat`, or none
  for CSV and text cells). A `duration` is a `[h]:mm` cell, which isn't a
  date ("isn't a date") and goes into Text as the text Excel shows **[R16]**.
- `ColumnSpec` is a column's type and settings (decimal places, currency,
  options, date pattern, time shown to, `link_to`). It is built from a stored
  `Column` for an existing table, or from a planned column of a new table,
  so the same rules check both **[R19]**.
- `Reading` holds the per-column choices made on the review and stored on
  `ImportColumn`: date order, time zone, percent reading, phone country (or
  none: kept as written, V17), kept as written (spaces, spellings, links,
  phones), merged spellings; for a Link, a `LinkLookup` port built from the
  *destination* column's `link_to` and loading only the keys the file names
  (`WHERE k_<id> = ANY(%s)`, §2.2) **[R19]**.
- `Fits(value, notes)` carries the stored value and what was done to it
  ("trimmed", "https:// added", "phone tidied", "spellings merged"), which the
  review counts. `DoesntFit(reason)` carries the spec's exact reason text.
- `show` renders stored values for display, in batches, so that link values
  show as the linked record's display column, never its id: `LinkLabels` is
  a port that resolves all the record ids of one page in one query per
  linked table **[R19]**. Numbers get thousands separators, the column's
  decimal places or Excel's General (15 significant digits, scientific
  notation at the thresholds pinned by tests **[R17]**), currency symbol and
  percent; dates use the column's date pattern (V8, taken from the cells'
  format; see Q3); Date & time is shown in the viewer's time zone (V10 L3).
- `suggest` implements the ordered type table, the 90% rule, "Mostly whole
  numbers", "No saved values", Long text, the choice rules, and the format
  defaults ("2 decimal places, as most cells show", "₹, as most cells show",
  "Shown to the minute, as most cells show", the text-date order).
  `suggest` asks the readers themselves whether each value fits (their own
  `read`), so a suggestion and a reading can't disagree; the suggestion's
  own rules (leading zeros are never a number, the 90% rule) sit on top.

Inside, one reader class per type sits in a registry keyed by type: an
internal seam whose per-type tables in the spec map onto parametrised tests.
Callers never pick a reader.

`ExcelFormat` (hand-rolled, see FRAMEWORK-USAGE) interprets a number-format
code **[R17]**: sections (`pos;neg;zero;text`), quoted literals, `\`
escapes, colours (`[Red]`), `_x` and `*x` padding, `@`, locale prefixes
(`[$-en-IN]`), currency (`"₹"#,##0.00`, `[$₹-4009]`, `[$$-409]`,
`[$€-1]`), `,` thousands separators and `,` scaling, zero padding
(`00000`), percent, scientific, General, and date, time and duration codes
(order, separator, month style, precision shown). It is the **one date
classifier**: `ExcelFormat.is_date` decides whether a number cell is a date,
and a number that openpyxl left as a float but whose format is a date is
converted with the same millisecond rounding **[R16]**. An unsupported code
is treated as General, and a number going into Text then keeps General
text, with a technical test per code. The format never decides a *stored*
number, only how it is shown and the text a number cell gives a Text
column.

The same `read` is used by the import and by Rows to fix (§9), and later by
paste and the form.

### 2.2 `tables.keys`: one key rule

```python
normalise_key(value) -> str        # the only implementation of the key rule
display_key(value) -> str          # for matching a link on the display column (Q9)
```

Key and unique values are compared ignoring letter case and **all**
whitespace. The whitespace class is spelt out once: ASCII space, tab, line
feed, carriage return, vertical tab, form feed, NBSP (U+00A0), U+1680,
U+2000–U+200B, U+2028, U+2029, U+202F, U+205F, U+3000 and U+FEFF. Letter
case uses Python's `str.casefold()`, which is fixed by the Unicode version,
unlike Postgres `lower()`, whose result for characters such as İ and ß
depends on the database's collation provider.

The review asked for one `normalise_key` plus an agreement test against a
SQL `fb_key()` **[R10]**. This design removes the second implementation
instead: the rule is **computed in Python only, and stored**. Every key or
unique column `c_<id>` (from slice 3) has a companion column `k_<id> text` holding
`normalise_key(value)`, written by `records` on every save; the unique index
is on `k_<id>`, and every lookup (update matching, links, rechecks,
`LinkLookup`'s `WHERE k_<id> = ANY(%s)`) compares `k_<id>` with values
normalised in Python. With one implementation there is nothing to drift.
The agreement test becomes "the unique index refuses two values
`normalise_key` calls equal, and accepts two it calls different", run for
every listed whitespace character and for İ/i̇, ß/ss and Σ/σ/ς.

`display_key` is `casefold()` after trimming surrounding whitespace, with
inner spaces kept (Q9). Table names use `normalise_key` too, stored as
`Table.name_key`.

### 2.3 `imports.spreadsheet`: a file into rows of cells

```python
open_upload(upload_or_file, name) -> Workbook            # raises Refused(message)
Workbook.sheets -> list[SheetInfo]                       # name, hidden, filled-row count
Workbook.default_sheet -> str                            # the spec's choosing rule
Workbook.rows(sheet) -> Iterator[SheetRow]               # lazily; SheetRow(number, cells)
```

Two adapters, chosen by content, not extension:

- **.xlsx**, read by our own adapter in one streaming pass over each sheet's
  XML (openpyxl's read-only reader was replaced after review: it expanded
  sparse rows to the full width, dropped out-of-order and unreferenced cells,
  and mis-decoded text; see FRAMEWORK-USAGE). Each `<c>` gives its raw value,
  its formula (so a formula saved without a value is told from a blank in the
  same pass) and its number format (cellXfs → numFmts, or Excel's built-in
  table from openpyxl). Only rows and cells the file holds are read; empty
  rows are dropped before any `Cell` is built; a sheet keeps at most 51,000
  filled rows (the rest are counted) and 5,000,000 cells. Dates are converted
  from the raw serial by one rule, decided by `ExcelFormat.is_date`: the 1900
  and 1904 systems, milliseconds kept and float noise rounded, Excel's
  fictitious 29 February 1900 kept apart. Text is decoded exactly: OOXML
  `_xHHHH_` escapes per text run, escaped underscores kept, surrogate pairs
  joined. **[checked]** in the spike with openpyxl: percent cells give 0.125
  with `0.0%`, currency formats come through as written, `00000` is kept as
  the format, hidden sheets are marked.
- **.csv**, the `csv` module: every value is a text cell. Encoding: UTF-8
  with or without a BOM, UTF-16 by its BOM, else Windows-1252 when the bytes
  aren't valid UTF-8, with the five bytes `cp1252` leaves undefined (0x81,
  0x8D, 0x8F, 0x90, 0x9D) decoded as Latin-1 rather than replaced, so no
  value is silently changed. Separator: `csv.Sniffer` limited to comma,
  semicolon and tab, defaulting to comma. (Q1.)

Refusals, with the spec's exact sentences, all before anything is stored
beyond the upload: over 50 MB (§5); empty file **[R13]**; an old .xls (an
OLE file with a `Workbook` or `Book` stream) → "suppliers.xls is in the old
Excel format. Open it in Excel, save it as .xlsx, and upload that." (V17);
password-protected (an OLE file with an `EncryptedPackage` stream)
**[checked]**; not a spreadsheet → "This file isn't a spreadsheet. Upload
an .xlsx or .csv file."; a sheet over 50,000 filled rows.

The review is recomputed on every change of choice, so the parsed sheet is
cached beside the upload in storage (one compressed file per sheet read).
The cache serves **only the review**; the import job always parses the
stored original file (§7), because the cache is deleted with the upload
after 24 hours and Run again can come days later **[R5]**.

### 2.4 `imports.pipeline`: parse → map → check → preview → apply

Callers never see the steps. The interface is four calls:

```python
review(upload, choices: Choices, user) -> Review             # everything the wizard shows
start(upload, choices: Choices, snapshot: str, user, typed_count: int | None) -> Import   # or Refused
run(import_id) -> None                                       # the job body
run_again(import_id, user) -> Import                         # or Refused
required_rights(choices, table) -> set[Right]                # used by review, start and run
```

- `Choices` is the complete, serialisable set of what the person chose:
  sheet, header row or none, destination (new table name and module, or an
  existing table), per file column the action (map, skip, add) and its
  settings and `Reading`, mode and match column, display column. The client
  holds it and sends it whole; the server keeps nothing between steps. A
  missing choice takes its default, so `review(upload, Choices())` returns
  every suggestion.
- `Review` contains the sheet list, the first 10 rows, the chosen header,
  the destination and its ranked alternatives, each column's suggestion,
  reason, samples, fit count, notes and override buttons, the modes on
  offer, and the **preview**: the counts line, grouped reasons, the left-out
  line, the undo warning, the Import button label, whether typing the count
  is required, and a **signed snapshot** **[R12]**.
- **The snapshot.** `review` returns a token made with
  `django.core.signing.dumps` holding the upload id, a hash of the
  canonical JSON of the Choices, the counts and the set of row numbers the
  preview sent to Rows to fix. `start` checks the signature, the upload and
  the hash (a mismatch is refused: the client must preview what it
  imports), checks a typed count against the snapshot's update count, and
  stores the snapshot's counts and set on the Import. The job's "N more rows
  went to Rows to fix because the table changed after the preview" is the
  size of (rows the job sent to fix) − (the snapshot's set).
- **Rights.** `required_rights(choices, table)` is the one function that
  says what a set of choices needs: add for "Add every row" or added rows,
  edit for updates, change_columns for an added column, create_tables in
  the module for a new table. `review` uses it to decide what to offer;
  `start` uses it to **refuse** what the user can't do, with no fall-back
  to an allowed mode **[R27]**; the job uses it to re-check before saving.
- **Ownership.** `review` and `start` answer 404 unless `upload.created_by`
  is the caller **[R13]**.
- Inside: **map** turns the sheet and choices into planned columns or
  column mappings; **check** reads every cell with `values.read`, then
  applies the table's rules through `records.TableRules`, against the live
  table or an empty one for a new table; **preview** counts the outcomes;
  **apply** (only in `run`) saves through `records.save_rows`. Preview and
  apply run the *same* map and check code.
- **Speed [R9].** The check of each column is memoised per upload by
  `(sheet, header, column position, ColumnSpec, Reading)`, so changing one
  column's type re-reads only that column; suggestions are computed once per
  sheet and header. The table-rule pass over whole rows is cheap. A test
  pins a 50,000 × 10 review, after one column's change, at under 2 s.
- `review` never writes: no Import, no record, no sequence value. That is
  how "I cancel" leaves the next record number untouched.

### 2.5 `tables.rights`: who may do what

```python
can(user, right: Right, target: Table | Module) -> bool
require(user, right, target) -> None          # Denied → 403, or NotFound → 404 when not viewable
holders(table, rights: set[Right]) -> QuerySet[User]   # people holding every right, owners and admins included
Table.objects.where(user, right)              # QuerySet of tables the user holds a right on
```

Rights (V1): per table `view`, `add`, `edit`, `change_columns`, `own`; per
module `create_tables`; app admin. Viewer, Editor, Owner and Admin are
presets. Stored in two fixed tables, `TableRight` and `ModuleRight`; the app
admin is Django's `is_superuser`.

`can` is implemented as a **Django authentication backend** whose
`has_perm(user, "tables.add_records", table)` answers object-level
questions, Django's hook for object permissions. Every `can_*` flag the API
sends to the client is computed by the same `can` calls the handlers make
**[R24]**. `holders` builds the assignee list **[R24]**.

### 2.6 `tables.records`: the one row-save path

```python
save_rows(table, drafts: Sequence[Draft], by: User, *, source: Source) -> list[Outcome]
remove_rows(table, record_ids, by: User, *, source: Source) -> None     # undo; writes history [R26]
TableRules.for_table(table) / TableRules.for_new(planned_columns)
TableRules.check(drafts) -> list[list[Problem]]
on_saved(callback)                              # rows_to_fix registers here at start-up (slice 4)
```

- A `Draft` is `add(values)` or `update(record_id, values, expected_version)`
  where values are already read.
- `save_rows` is called inside a transaction holding the table's save lock
  (§8). It checks every draft again with `TableRules` (required, key and
  unique against the table and the other drafts, link targets exist),
  writes the rows (and their `k_<id>` key columns), bumps `version`, writes
  one `RecordChange` per changed record with old and new values and any
  note ("rounded 3.5 to 4"), written with `bulk_create`. It returns the
  saved record ids; the import job (and later Rows to fix) records its own
  `AddedRecord`s from them, so `tables` never depends on `imports`.
- An update never writes the match column; a row whose only difference is
  the spelling of its key is unchanged (V7) **[R25]**. An update whose values
  equal the stored ones writes nothing and returns `changed=False`.
- Outcomes: `Saved(record_id, action, changed)`, `Refused(problems)` or
  `Conflict(current_version, changed_by)`.
- Batches: the import passes 500 drafts at a time, written with psycopg's
  pipelined `executemany`. If a batch hits a unique index (another session
  saved the same key), the batch is retried row by row, each in a savepoint,
  and the losing row becomes `Refused("already exists")` (V11).
- **After commit, not inside it [R22].** `save_rows` collects the key,
  unique and link values it touched and, through `transaction.on_commit`,
  hands them to the callbacks registered with `on_saved`. Rows to fix
  registers one at app start-up (explicit, instead of a Django signal, so
  the dependency is visible). Nothing about waiting rows runs inside a
  saving transaction, so a 50,000-row import doesn't recheck in its
  transaction.

### 2.7 `tables.schema`: tables and columns at run time

```python
create_table(module, name, columns: Sequence[ColumnPlan], by) -> Table
add_column(table, plan: ColumnPlan, by) -> Column
change_column(column, by, **changes) -> Column   # e.g. add an option, Text → Long text
remove_column(column, by)
trash(table, by) / restore(table, by) -> Table / purge(table)
```

Covered in §10.

### 2.8 `rows_to_fix`

```python
list_rows(table, user, filters, page) -> Page[WaitingRow]          # paged on the server [R22]
edit(row_id, cells: dict[column_id, str], version, user) -> EditResult
save(row_id, version, user) -> EditResult                          # "Fits now" → Save
group_fix(table, problem, fix, row_ids | ALL, user) -> GroupResult
discard(row_id, reason, version, user) / assign(row_ids, assignee, user) / comment(row_id, text, user)
export(table, filters, user) -> bytes                              # .xlsx
```

Covered in §9. Nothing here writes to a runtime table directly.

### 2.9 `imports.history`

```python
state(import_) -> LineState      # the one liveness rule [R4]
lines(user, *, table=None) -> list[Line]
download(import_id, user) -> File
undo_warning(import_id, user) -> Warning
undo(import_id, user) -> None    # or Refused
```

`state` is called by the status endpoint, the Imports tab, the app's
Imports page and the Run-again check; nothing else decides whether a line
is running, queued or interrupted (§7).

## 3. API layer: Django Ninja, with a generated TypeScript client

**Django Ninja**, not Django REST Framework. DRF is the community's most
common choice, but here:

- One schema system. Ninja's request and response schemas are Pydantic
  models that both validate and generate the OpenAPI document, so the
  document can't drift from the code. With DRF the serializers validate and
  drf-spectacular infers the document; custom views need hand-written
  `@extend_schema` annotations to describe them.
- The payloads aren't model-shaped: the review, preview and rows-to-fix
  payloads are computed, and runtime-table records have no model, so
  ModelSerializer and ViewSets would go mostly unused.
- Ninja has session authentication with Django's CSRF check on by default
  (`django_auth`) and an `export_openapi_schema` command **[checked]**.

**One error shape [R14].** Every error body is `{"message": "<sentence>"}`
(plus fields such as `current` on a conflict). One exception handler maps
Ninja's `ValidationError` (422), `AuthenticationError` (401), `Http404`
(404), our `Refused` (409, or 413 for size) and `Denied` (403), and any
unexpected exception (500, "Something went wrong.", logged, no SQL or
traceback in the body). Each operation declares its 4xx responses with that
schema, so `openapi-typescript` types them. Path ids are typed
`conint(ge=1, lt=2**63)`, so an out-of-range id is a 422, not a database
error **[R13]**.

Every operation is on one `NinjaAPI(auth=django_auth)` at `/api/`. Sign-in,
sign-out and the CSRF-cookie endpoint have `auth=None`; Ninja then runs no
CSRF check, so sign-in and sign-out are wrapped in Django's `csrf_protect`
**[R14]**.

Validation layers: Pydantic (through Ninja) for request shapes; Django's
`EmailValidator` and `URLValidator` inside the Email and URL readers;
`full_clean()` on fixed models; `values` and `TableRules` for cells and
table rules.

Typed calls: `manage.py export_openapi_schema` writes
`web/src/api/openapi.json`; `openapi-typescript` turns it into
`schema.d.ts`; `openapi-fetch` and `openapi-react-query` give typed
TanStack Query hooks. `scripts/check.sh` fails when the generated file is
stale, and the test run validates the document with `openapi-spec-validator`.

**Client staleness [R12, R5/R6].** The wizard uses `keepPreviousData` for
the review query, ignores replies to superseded Choices (the request carries
a sequence number the reply echoes), and disables Import while a review is
in flight, so the button never imports Choices the person hasn't previewed.
The snapshot check on the server backs this up.

## 4. Sign-in and users

- A custom user model `accounts.User(AbstractUser)` from the first
  migration, with `time_zone`, `date_order` (day/month or month/day) and
  `country` (ISO region), each blank by default. Time zones are validated
  with `zoneinfo` and countries with `phonenumbers`' regions on write *and*
  on read, so a bad stored value falls back instead of breaking every
  review (Optional 4).
- Sign-in with `django.contrib.auth` and database sessions; the SPA sends
  the CSRF token from the `csrftoken` cookie as `X-CSRFToken`.
- Browser fallback: the client sends the browser's time zone and locale
  with every request as headers; `accounts.viewer(request) -> Viewer`
  resolves profile, then headers, then UTC, day/month and no country. With
  no country, phones without a code are kept as written, shown as
  "Phones without a code kept as written; choose a country to tidy them"
  with Change (V17). Every module takes a `Viewer`, never the request.
- Users are seeded (admin Siraj, Asha, Sam, Ravi) by `manage.py seed`, and
  `manage.py add_user` and `manage.py grant` manage the rest (V10 L4, Q5).

## 5. Uploads

`POST /api/uploads` (multipart) stores the file with Django's storage API
under `uploads/<uuid>/<file name>`, creates an `Upload` row owned by the
caller, and answers `review(upload, Choices())`.

The 50 MB limit **[R15]**:
- the browser checks the size first and shows "This file is larger than
  50 MB." without uploading;
- a custom upload handler counts bytes as they arrive and raises
  `StopUpload` past 50 MB; the view then answers 413 with the same
  sentence; Django's handlers spool uploads over 2.5 MB to a temporary
  file, so nothing large sits in memory;
- nothing on the multipart route reads `request.body` (that would raise
  `RequestDataTooBig`, a bare 400).

An empty file is refused before any row is written **[R13]**. Uploads that
never became an import are removed after 24 hours by a periodic job, their
storage files deleted in `on_commit` (Optional 5).

## 6. How a 50,000-row import runs

**In a background job, never in the request.** Pressing Import calls
`pipeline.start`, which, in one transaction:

1. checks the snapshot, the upload's owner, `required_rights` (refusing a
   right the user has lost), that the destination table isn't trashed and
   that every mapped column exists, refusing with the spec's sentence;
2. creates the `Import` row (status `queued`, `attempt` 0), storing the
   `Choices` exactly as previewed and the viewer's settings (time zone, date
   order, country) as JSON, so the job and Run again plan with the same code
   and inputs as the review; and the `ImportColumn` rows, the resolved
   per-column record the data model asks for;
3. copies the original file into `imports/<id>/<file name>`;
4. stores the snapshot's counts and fix-row set;
5. defers `run_import(import_id)` with Procrastinate, with
   `lock="table-<id>"` for an existing table, or
   `lock="newtable-<module id>-<normalise_key(name)>"` for a new table, so a
   second same-name import queues and then fails fast instead of blocking a
   worker on the unique index **[R28]**.

The task is registered on a Procrastinate `Blueprint` that
`PROCRASTINATE_ON_APP_READY` adds to the Django app, as Procrastinate's docs
recommend. Procrastinate's Django connector defers through Django's own connection
**[checked]**, so either the Import and its job both exist, or neither does.

**Why Procrastinate.** Postgres only, production/stable, Django integration
with its own migrations and `manage.py procrastinate worker`. Its fetch
skips a job whose lock is held by a `doing` job or an older `todo` job, in
`priority DESC, id ASC` order with `SKIP LOCKED` (confirmed by the review),
so a waiting import stays queued in FIFO order and never holds a worker.
`priority` is constant for imports, so `id` sets the order **[R28]**.
django-q2 polls an ORM broker with no per-key ordering; Celery needs a
broker. Django 6's Tasks has no production backend in core (§1).

**The worker [R28].** `procrastinate worker --concurrency=4` for the
`imports` queue, and maintenance jobs (the liveness sweep, upload cleanup)
on their own `maintenance` queue served by a separate worker process, so a
long import never delays the sweep. Each running import uses two Django
connections (`default` and `progress`).

**Progress.** The job's work happens in one transaction (§7), so progress
is written through a **second Django database alias, `progress`**, same
database, autocommit, `CONN_MAX_AGE = 0` **[R1]**, every 500 rows:
`done_rows`, `total_rows`. **[checked]**: it is a separate connection that
sees none of the main transaction's work. The progress writer raises
unless exactly one row matched (`WHERE id = %s AND attempt = %s AND status
= 'importing'`), so misuse, such as an Import created on another alias's
uncommitted transaction, fails loudly **[R8]**. The browser polls
`GET /api/imports/<id>` every second while the line is queued or importing.

**No deadlock with progress [R6].** The main transaction never updates or
locks the `Import` row until its last statement, and never takes `SELECT …
FOR UPDATE` on it. Inserting `AddedRecord` and `RowToFix` rows only takes a
`KEY SHARE` lock on the Import row, which a progress `UPDATE` of non-key
columns doesn't wait for.

**Closing the browser** changes nothing: the job runs in the worker, and the
summary is on the history line.

## 7. The import job: transactions, attempts and liveness

### 7.1 Claim, with an attempt token [R2] and a session run lock [R1]

On the `progress` connection, autocommit:

```sql
SELECT pg_try_advisory_lock(2, :import_id);          -- the run lock, session level
UPDATE imports_import
   SET status = 'importing', attempt = attempt + 1, claimed_at = now(),
       last_progress_at = now(), worker_pid = :default_backend_pid
 WHERE id = :import_id AND status = 'queued'
RETURNING attempt;
```

(`:default_backend_pid` is `pg_backend_pid()` read first on the `default`
connection, the one that will hold the main transaction.)

If the lock isn't granted or no row comes back, the job exits without doing
anything (a late or second job). The run lock is a **session** lock held by
the `progress` connection from the claim until *after* the final status
write, released in `finally` (and the connection closed if the unlock
fails). So a rollback of the main transaction doesn't release it, and the
liveness check can't see the line as dead between the rollback and the
"interrupted" write that carries its reason. `CONN_MAX_AGE = 0` on
`progress` means a leaked session lock can't outlive the task.
`worker_pid` is the main connection's backend pid, for the stall rule.

### 7.2 The work, in this order [R5]

1. **Parse the stored original file**, before `atomic()`: the whole sheet
   is read into memory once (rows of `Cell`s). Parsing never happens with
   a transaction open.
2. `transaction.atomic()` on `default`, with `SET LOCAL
   idle_in_transaction_session_timeout = '10min'` (Python planning between
   statements counts as idle) and `statement_timeout = '5min'` **[R7]**.
3. **Locks**, in the lock order (§8): the destination's import lock
   exclusive (an existing table, slice 5) and each link target's import
   lock shared (links, slice 3).
4. **Re-check** `required_rights`, that the table isn't trashed, and that
   every mapped column exists; failing → interrupted with the spec's
   sentence.
5. **Plan** (reads only): map and check every row against the table as it
   is now, including the live key index.
6. **DDL**, late: create the `Table` and `Column` rows and the runtime table
   for a new table, or `ALTER TABLE … ADD COLUMN` for added columns, with
   `SET LOCAL lock_timeout = '30s'` and one retry. Because DDL comes after
   planning, `ACCESS EXCLUSIVE` is held only for the batches, not for
   parsing and planning.
7. **Batches** of 500 through `save_rows`; progress every batch; the fault
   hook after each row.
8. `RowToFix` rows, in bulk.
9. **The final `Import` update**, the last statement:
   `UPDATE … SET status='done', counts… WHERE id=%s AND attempt=%s AND
   status='importing'`; it raises (rolling everything back) unless one row
   matched **[R2]**.
10. Commit; then release the run lock.

**Nothing half-done.** If anything fails before commit, the whole
transaction rolls back: no records, no table, no column, no row to fix (DDL
is transactional in Postgres). Then, on `progress`, still holding the run
lock, the job writes `interrupted` with "stopped because", conditional on
the attempt:

- the name was taken first (unique violation on the live-name index of
  `(module, normalise_key(name))`) → "Purchasing already has a table called
  Suppliers.", and the line offers "Import into Suppliers" to people who can
  view it (V13), on the import's own line, not only the admin page
  **[R27]**;
- a mapped column gone, the table removed, or a right lost → the spec's
  sentence;
- anything else, including the test's forced failure → "The server stopped
  during the import. Nothing was saved." (V10 L2).

**A row is never half-saved.** A row is one `INSERT` or `UPDATE` of one
runtime-table row plus its history entry, in the caller's transaction. A
row that can't be saved whole is refused before anything is written for it;
a database-level refusal on one row is caught by a savepoint around that
row, and the row goes to Rows to fix with its reason.

**The forced failure.** `run_import` calls a fault hook after each saved row;
tests replace it to raise after row 5,000. In development,
`FEATHERBASE_FAIL_IMPORT_AFTER_ROW=<n>` sets it, honoured only when `DEBUG`
is on.

### 7.3 Liveness: one rule [R3, R4, R7]

`history.state(import)` decides, for a line whose stored status is `queued`
or `importing`, whether it is really running:

- **importing**: running while its run lock is held. The check is a
  `pg_try_advisory_xact_lock(2, id)` inside a short `atomic()` (never the
  session form, so a request can't leave a lock behind on its connection).
  If it is granted, nobody runs the import: the line is set `interrupted`
  ("The server stopped during the import. Nothing was saved."), conditional
  on its attempt.
- **queued**: fine while its Procrastinate job is `todo` or `doing`. A
  `doing` job whose line never got past `queued` (a crash between
  Procrastinate's claim and ours) is covered by the sweep below.

The **sweep**, a periodic Procrastinate job every minute on the
`maintenance` queue:

1. `get_stalled_jobs()` (heartbeat-based, older than
   `FEATHERBASE_STALLED_WORKER_SECONDS`, Procrastinate's 30 s) for
   `run_import`; each whose run lock is free is finished as failed, which
   frees its `table-<id>` or `newtable-…` lock so later imports aren't stuck
   behind it (Elysia F32), and its line is set `interrupted`, conditional on
   its job id;
2. calls `state` for every `importing` line;
3. **the stall rule**: a line `importing` with its run lock held but no
   progress write for `FEATHERBASE_STALL_SECONDS` (5 minutes) →
   `pg_terminate_backend` of the main session (`worker_pid`, if it is still
   the session that claimed) and of the session holding the run lock, then
   the line is set `interrupted`, conditional on its attempt. A frozen worker
   is idle in its transaction, where `pg_cancel_backend` does nothing, so
   both sessions are ended; the rollback leaves nothing, and when the worker
   thaws, its writes fail on its dead connections.

Step 1 skips a stalled job whose run lock is still held: that worker is
frozen, not dead, and the stall rule decides about it.

`run_import` is declared with `retry=False`, so Procrastinate never re-runs
an import behind Run again's back **[R3]**.

**Timeouts on web connections [R7]:** `lock_timeout = 3s` and
`idle_in_transaction_session_timeout = 30s`, set in the `default` alias's
connection `OPTIONS` for the web process; the worker process overrides them
per transaction as in 7.2.

### 7.4 Run again [R27]

```sql
UPDATE imports_import SET status = 'queued', stopped_because = ''
 WHERE id = :id AND status = 'interrupted' RETURNING id;
```

Only when a row comes back is a job deferred, with
`queueing_lock=f"import-{id}"` so a double click defers once. Before that,
synchronously, the stored choices are checked as `start` checks them
(rights; mapped columns exist, from slice 5), so "Notes no longer exists in Products;
start a new import." is said at once. The line then shows Queued,
Importing, Done, and no Run again. The job parses the stored original.

## 8. Versions, locks and concurrency

### 8.1 The lock order [R6]

Every code path takes locks in this order and never the reverse:

1. advisory locks, in ascending `(namespace, id)`;
2. the `Table` row;
3. the `Import` row;
4. the `RowToFix` row;
5. the runtime record.

| Advisory lock | Taken by | Kind | Others see |
|---|---|---|---|
| import lock `(1, table_id)` | the import job, for its destination | exclusive, transaction-level, waits | — |
| | the import job, for each link target | shared, transaction-level, waits | — |
| | column changes, undo | shared, **try** | "An import into Products is running; try again in a moment." at once |
| | row saves (rows to fix, later the grid) | shared, waits up to 3 s | then the same sentence (V10) |
| run lock `(2, import_id)` | the import job, on `progress` | exclusive, **session**, from claim to final write | liveness (§7.3) |

Taking link targets' import lock shared means `CREATE TABLE … REFERENCES
t_<products>` (SHARE ROW EXCLUSIVE on Products) never runs while a Products
import or undo holds it, and vice versa, so they queue on the advisory lock
instead of timing out on table locks (K30). An undo blocked by a running
import that merely links to its table says "An import linking to Products
is running; try again in a moment." (V16).

### 8.2 Concurrent cases

- **Two imports into one table:** serialised by Procrastinate's job lock (the
  second shows Queued) and by the advisory lock.
- **Two new-table imports with one name:** the `newtable-…` job lock queues
  the second; when it runs, the name is taken → interrupted with
  "Purchasing already has a table called Suppliers."
- **A table changed after the preview:** the job re-plans under the import
  lock against the live columns and key index, and matches updates to
  records then, not from the preview. The extra rows sent to fix are
  counted against the signed snapshot's set (§2.4). Only what makes the
  import impossible refuses it (V6).
- **Two fixers at once:** shared save locks don't block each other; the
  waiting-row lock and the unique indexes order them.

### 8.3 Versions

Every runtime row has `version`, starting at 1; every update is `UPDATE …
SET …, version = version + 1 WHERE id = %s AND version = %s`. An import
update reads the version under the import lock. A waiting row has its own
`version`, bumped by every change to it (edit, recheck that changes its
problems, assign, discard), and every bump sets `updated_by` **[R23]**, so
"Asha changed this row while you were editing it. Your change wasn't saved."
names the right person.

## 9. Rows to fix

### 9.1 What a waiting row holds [R21]

- `original`: each file column's `Cell` as read from the file, by file
  position.
- `current`: per table column, either `{"held": <Cell>}`, the file's cell
  kept as it was read (so 12.345 shown as 12.35 stays 12.345, `#N/A` stays an
  error, a formula with no saved value stays one), or `{"typed": "<text>"}`
  once someone types. A typed value is read as a text `Cell` with the
  import's stored `Reading` for that column, or the editor's own settings
  for a column the import didn't fill.
- the action and matched record, `problems` (column, reason, and an
  indexed **problem key** `(table, column, normalised value, reason code)`),
  status, version, `updated_by`, assignee.

**NUL characters [R18].** `jsonb` can't hold `\u0000`, so text in
`original`, `current` and history JSON is stored with NUL escaped (a fixed
escape, reversed on display and export). A CSV row holding a NUL waits in
Rows to fix with "has a character that can't be stored"; it doesn't
interrupt the import.

### 9.2 Edit, recheck and save in one transaction [R20]

`edit` and `save` run in **one** transaction:

1. take the table's shared save lock, waiting up to 3 s;
2. `SELECT … FOR UPDATE` the waiting row;
3. check `status = 'open'` and the version (a mismatch → `Conflict` with the
   row as it is now and who changed it);
4. write the typed text;
5. recheck the row;
6. if it fits and the editor holds the right for its action (add for an add
   row, edit for an update row), save the record through `save_rows`, record
   the `AddedRecord`, and set the status added or updated; otherwise leave
   it open with its problems.

A fix also locks the row's `Import` `FOR SHARE` and refuses if it has been
undone (§11) **[R26]**. **Only when the 3-second lock wait times out** is the
edit kept in a separate short transaction (still version-checked), and the
answer is "An import into Suppliers is running; try again in a moment."
Discard and assign go through the same lock-row, check-status, check-version
steps, and discard requires a non-empty reason **[R20]**.

After its own save leaves the row open, the editor adopts the version and
cells the server returns; a background refetch never replaces the row an
editor has open **[R23]**.

### 9.3 Rechecks, set-based and after commit [R22]

The `on_saved` callback (§2.6) runs after the saving transaction commits.
It finds the open rows whose problem key matches a touched value (an
indexed lookup on `(table, column, normalised value)`), locks them with
`FOR UPDATE SKIP LOCKED` (a row being edited is skipped; its editor's save
rechecks it anyway), rechecks them and **persists** the new problems, so
the list's filters and the export read stored results. A row that now fits
shows "Fits now" with Save and is never saved by itself. Rows in tables
linking to the saved table are found the same way through their link
problem keys. After a group fix that changes a column, the affected rows
are rechecked the same way. A second file row with the same key keeps "is
also in row <n>" until its key is changed (V15).

The list is paged and filtered on the server (by import, problem,
assignee, status).

### 9.4 Rights [R24]

Fix, discard and assign need add or edit on the table; Save needs add for
an add row and edit for an update row. The assignee list is
`rights.holders(table, rights the selected rows need)`, owners and admins
included (V11); the server re-checks at assign.

## 10. Runtime tables and columns, created safely

Each table is a real Postgres table `t_<table id>`; each column is
`c_<column id>`, and a key or unique column also has `k_<column id>` (§2.2).
**Identifiers are built only from integer ids**, never from anything a
person typed: names live in the `Column` and `Table` rows. SQL is composed
with psycopg's `sql.Identifier` and `sql.SQL`, and all values are bound
parameters **[checked]** through Django's `connection.cursor()`. One private
module, `tables/_runtime_sql.py`, is the only place that writes SQL for
runtime tables.

| Type | Postgres column |
|---|---|
| Text, Long text, Email, URL, Phone, Single choice | `text` (Text's 255-character limit is a rule in `values`, so "Make Notes Long text" changes metadata only) |
| Multiple choice | `text[]` |
| Whole number, Number, Currency, Percent | `numeric` (values already rounded to 15 significant digits; no float) |
| Yes/No | `boolean` |
| Date | `date` |
| Date & time | `timestamptz(3)` |
| Link | `bigint REFERENCES t_<other>(id) ON DELETE RESTRICT` (V2) |

Every runtime table also has `id bigint GENERATED ALWAYS AS IDENTITY`,
`version`, `created_at`, `created_by`, `updated_at`, `updated_by`. A key or
unique column has `CREATE UNIQUE INDEX … (k_<id>)`.

**Why not dynamic Django models with the schema editor.** The app registry
is process-wide and built at start-up; runtime models would have to be
rebuilt in every web and worker process when any table changes, can leak
into the migration autodetector, and the key columns and cross-table
foreign keys need hand-built definitions anyway. Quoted SQL from ids is the
smaller surface, and it is tested directly (names with quotes, spaces and
SQL in them never reach SQL).

**Trash, restore, purge.** A trashed table keeps its runtime table; it is
hidden from every list and refused by every entry point except restore.
Restoring a table whose name has since been taken restores it as
"Suppliers (2)" (the next free suffix) and says "Restored as “Suppliers
(2)”: Purchasing already has a table called Suppliers." (V17). Purging drops
`t_<id>` and sets `Import.table` to null; it is refused while another
table, trashed or not, links to it, because `DROP TABLE` would fail on the
foreign key **[R26]**. Removing a column drops `c_<id>` (and `k_<id>`);
`ImportColumn` keeps the header and name, so "Notes no longer exists in
Products" can be said.

## 11. Undo [R26]

`undo` runs in one transaction:

1. advisory locks in order: the import lock of the table, and of each
   table linking to it, shared and **try** (refused with "An import into
   <table> is running; try again in a moment.", or V16's "An import linking
   to <table> is running…");
2. the `Import` row `FOR UPDATE`, refusing unless it is `done`;
3. the open rows to fix of this import, `FOR UPDATE`;
4. read its `AddedRecord`s;
5. count rows linking to them **from every table, trashed ones included**;
   any → refused with "<n> rows of <table> link to rows this import added."
   (also for a created table, V14);
6. an existing table: `records.remove_rows` for the added records (history
   is written); a created table: `schema.trash`;
7. discard the open rows with the reason "import undone"; mark the Import
   undone by and at.

A foreign-key error (`23503`) that still slips through is mapped to the same
refusal, and a lock timeout to the running sentence. The warning's "Sam
changed 3 rows since." counts records of the import changed by anyone else
afterwards, and, for a created table, rows that later imports or other
people added (V17). "<n> rows were updated; undo can't restore their old
values" counts records whose `RecordChange` from this import or its fixes
changed a value (V16).

## 12. Original files

Django's storage API (`STORAGES["default"]`, a `FileSystemStorage` under
`var/media/` in development; any Django storage backend later). Uploads
under `uploads/<uuid>/`; an import's original under `imports/<import
id>/<file name>`, byte for byte, kept forever, also after the table is
purged. Storage writes aren't transactional, so deletes happen in
`on_commit` and an orphan `imports/<id>/` copy from a rolled-back start is
tolerated (and swept). Files are never served from a public media URL:
"Download file" is an API operation that checks the edit right and returns
a `FileResponse` with the original name.

## 13. Permissions at every entry point

Every operation runs `rights.require` on what it touches before anything
else; lists filter with `Table.objects.where`.

| Entry point | Right needed |
|---|---|
| Upload | signed in |
| Review, start | the caller owns the upload (else 404); destinations offered are tables the user can add to or edit, and modules where they can create tables; `required_rights(choices)` for what the choices do, refused at start |
| The job | `required_rights` again, under the lock |
| Run again | the importer, the owner or an admin, plus `required_rights` |
| Imports tab | view; "Download file" needs edit |
| App Imports page | admin |
| Undo | the importer, the table's owner, or an admin |
| Rows to fix: see, comment | view |
| Fix, discard, assign; be an assignee | add or edit; Save needs add (add rows) or edit (update rows); group fixes that change a column need change_columns |
| Records view and record panel | view |
| Trash and restore | own, or admin |

A table the user can't view answers 404, not 403. The one exception is the
name-taken sentence for a new table (V13). Each row of this table has an
HTTP test.

## 14. Tests, isolation and traceability

### 14.1 Test database isolation [R8]

- The test database is `fb2_django_t_<suffix>`, where the suffix is the
  first 8 hex characters of a hash of the checkout's absolute path (so a
  verifier's fresh clone on the same machine gets its own database), plus
  pytest-django's `_gw<n>` under xdist. `FB2_TEST_DB_SUFFIX` overrides it.
- At session end the fixture stops any in-process worker, calls
  `connections.close_all()`, and drops the database with retries.
- Tests that run the job body are
  `django_db(transaction=True, databases=["default", "progress"])`. After
  each, a fixture truncates `procrastinate_jobs`, `procrastinate_events`
  and `procrastinate_workers` (unmanaged, so `flush` leaves them) and drops
  every `t_*` table; it also does this once at session start, so a run
  killed halfway can't leave jobs for the next.
- Unit tests for `values`, `ExcelFormat`, `keys`, `suggest` and the file
  adapters use no database. Pipeline, records and rows-to-fix tests use the
  database in a rolled-back transaction (DDL included). The job is run by
  a real Procrastinate worker in-process (`run_worker(wait=False,
  install_signal_handlers=False, listen_notify=False)`).

### 14.2 Test files

Generated in code, as tasks.md asks: XlsxWriter for .xlsx with formats and
cached formula values, openpyxl for formulas saved without values,
msoffcrypto-tool for a password-protected workbook, an OLE container for
the .xls refusal.

### 14.3 Sabotage-proof tests [R29]

Each safeguard has a test that fails when the safeguard is removed: the
record version check, the attempt guard (a second job for the same attempt
does nothing), the job's rights re-check, `FOR UPDATE` on a waiting row that
already fits raced against Save on a table with no key (K31), Queued with
the worker stopped, the run lock across a rollback, and every refusal
rendered in the browser (including Run again and Restore).

### 14.4 Traceability

Each scenario has a test named after it: a marker,
`@scenario("A workbook with one sheet")`, on `test_a_workbook_with_one_sheet`;
Playwright tests use the scenario name as their title. `scripts/trace.py`
reads every scenario in `openspec/changes/*/specs/**/spec.md`, collects
markers and titles, and fails on a scenario of a finished task with no test,
or a test naming no scenario; tests marked `@technical("…")` are listed
separately. It runs in slice 1 **[R9]**.

### 14.5 Browser tests

Playwright (TypeScript) against Django serving the built app plus a worker,
on ports the OS chooses; one spec file per slice's "Try it", run by one
documented command next to `pytest` from slice 1 **[R9]**.

## 15. The front end

React 19 + Vite + TypeScript, TanStack Router (code-based routes) and
TanStack Query, **Tailwind CSS v4 with shadcn/ui** components (Button,
Input, Select, Dialog, Table, Tabs, Badge, Checkbox, RadioGroup, Tooltip,
Popover, Command). Contrast is checked against WCAG AA.

Screens: sign in; profile settings; modules and tables; the import wizard
(File → Header row → Destination → Columns, or Map and mode → Preview →
Done), following `prototype.html`; the read-only table view with the tabs
Rows, Imports and Rows to fix (<n>); a read-only record panel; the app
Imports page (admins); the trash.

In development Vite serves the app with a proxy from `/api` to Django; for
the browser tests and a single-port run, `pnpm build` output is served by
Django (WhiteNoise for assets, one catch-all view for the SPA routes).

## 16. Fixed tables (Django models)

Following `data-model.md`; additions noted.

- `accounts.User`: plus time_zone, date_order, country.
- `tables.Module`; `tables.Table` (module, name, owner, key column, display
  column, trashed_at, trashed_by; a unique index on `(module, name_key)` for
  tables not in the trash, where `name_key = normalise_key(name)`);
  `tables.Column` (table, position, name, type, required, unique, options,
  decimal places, currency, date pattern, time shown to, `link_to`,
  default); `tables.TableRight`, `tables.ModuleRight`;
  `tables.RecordChange` (table, record, version, by, at, kind, changes,
  note, import); `tables.Comment` (on a record or a waiting row).
- `imports.Upload` (temporary; created_by); `imports.Import` (as
  data-model.md, plus choices and viewer as JSON, attempt, claimed_at,
  worker_pid, done_rows, rows_total, last_progress_at, the snapshot's counts
  and fix-row set, job id); `imports.ImportColumn` (plus the full `Reading`, and `link_to`
  **[R19]**); `imports.AddedRecord`.
- `rows_to_fix.RowToFix` (as data-model.md, with `current` as held or
  typed cells, plus version, updated_by, updated_at); `rows_to_fix.Problem`
  (row, column, reason code, reason text, normalised value; indexed on
  `(table, column, normalised value)`).

## 17. When each review item lands

| Slice | Review items applied |
|---|---|
| Before slice 1 (this design, the scaffold and the test set-up) | 1–11; items 3 (the sweep for stalled jobs), 7 (the stall rule) and 11 (the .xls refusal) were missed and added at checkpoint 1 (VERIFY-1 D2, D6, D3) |
| 1 | 12 snapshot, 13 ownership and ids, 14 error shape, 15 the 50 MB refusal, 16 openpyxl (dimensions, lazy rows, one date classifier), the attempt and run lock (1–4) in the job, 9 Playwright and the trace script |
| 2 | 16 (`[$-en-IN]`, `[h]:mm`, 1904), 17 `ExcelFormat` scope, 18 NUL in readers |
| 3 | 19 links |
| 4 | 18 NUL in waiting rows, 20 one transaction, 21 held cells, 22 rechecks after commit, 23 the editor's version, 24 rights and assignees |
| 5 | 25 the match column |
| 6 | 26 undo |
| 7 | 27 rights at start and Run again (Run again itself exists from checkpoint 1), 28 the worker under load |
| Every slice | 29 sabotage-proof tests |

## 18. Left for later

Automations (task 7.3) wait until they exist. The grid, the table designer
beyond the review screen, and sign-up are out of scope.
