# Design: import from Excel or CSV (Django build)

How this change is built on Django. The behaviour is set by the three specs
in `specs/tables/` and the owner's decisions (V1–V16); this file covers only
*how*. Every framework and library choice, and everything hand-rolled, is
also listed in `FRAMEWORK-USAGE.md` at the repository root. Open questions
are in `docs/spec-questions.md`.

Facts this design depends on were checked in a throwaway spike (since
deleted). They are marked **[checked]**.

## 1. Stack and versions

| Part | Choice | Why |
|---|---|---|
| Language | Python 3.14, managed with `uv`, versions pinned in `uv.lock` | Given |
| Framework | **Django 6.1** (6.1.2) | See below |
| API | **Django Ninja 1.7** | See §3 |
| Jobs | **Procrastinate 3.10** (Postgres only) | See §6 |
| Database driver | psycopg 3.3 | Django's recommended Postgres driver |
| Spreadsheets | openpyxl 3.1 (.xlsx), xlrd 2.0 with `formatting_info=True` (.xls), `csv` (.csv) | See §5 |
| Phones | `phonenumbers` (Google's libphonenumber) | The standard; gives "valid for the country" and the international layout |
| Front end | React 19, Vite, TanStack Router and Query, Tailwind CSS v4, shadcn/ui | Given |
| Typed client | `openapi-typescript` + `openapi-fetch` + `openapi-react-query`, generated from Ninja's OpenAPI | See §3 |
| Tests | pytest + pytest-django; Playwright (TypeScript) for the browser | See §13 |

**Django 6.1, not 5.2 LTS.** Both run on Python 3.14. 6.1 is the current
stable release (August 2026), officially supports 3.14, and is supported to
December 2027; 5.2 LTS lasts to April 2028. Nothing is deployed, so the
longer LTS window buys nothing now, while starting on 6.x means the move to
the next LTS (6.2, due April 2027) is a minor-version bump instead of a
major one. 6.x also brings the `django.tasks` API; it is **not** used,
because core ships only development backends (`ImmediateBackend`,
`DummyBackend`) and the separate database backend (`django-tasks-db`) is
beta and doesn't declare 6.1 support. DRF, Ninja and pytest-django all
declare 6.1 support.

## 2. The module map

The project is one Django project, `featherbase`, with four apps. Each app
owns its fixed tables (ORM models and migrations) and exposes a few deep
modules. Callers use only the interfaces below; everything else is private
to the app (leading underscore or `_internal` package).

```
accounts/        users, profile settings, sign-in
tables/          modules, tables, columns, rights, records, history, comments, trash
  values/        reading and showing cell values, one reader per type   (deep)
  rights.py      who may do what                                        (deep)
  schema.py      creating and changing tables and columns               (deep)
  records.py     the one row-save path                                  (deep)
imports/         uploads, imports, history, undo, the import job
  spreadsheet/   files into rows of cells; .xlsx, .xls and .csv adapters (deep)
  pipeline.py    parse → map → check → preview → apply                  (deep)
  history.py     history lines, download, undo, run again
rows_to_fix/     waiting rows, fixes, assign, comments, export
web/             the React app (served by Vite in development)
```

### 2.1 `tables.values`: reading and showing a value

One interface for "read this cell into this column", whatever the type. The
rules of `tables/reading-cell-values` live here and only here.

```python
read(cell: Cell, column: ColumnSpec, reading: Reading) -> Fits | DoesntFit
show(value, column: ColumnSpec, viewer: Viewer) -> str
suggest(cells: Sequence[Cell], viewer: Viewer) -> Suggestion
```

- `Cell` is the normalised cell every file adapter produces:
  `kind` (blank, text, number, boolean, datetime, time, error,
  formula_without_value), `value`, and `format` (an `ExcelFormat`, or none for
  CSV and text cells).
- `ColumnSpec` is a column's type and settings (decimal places, currency,
  options, date format, time shown to, link target). It is built from a
  stored `Column` or from a planned column of a new table, so the same rules
  check both.
- `Reading` holds the per-column choices made on the review and stored on
  `ImportColumn`: date order, time zone, percent reading, phone country, kept
  as written (spaces, spellings, links, phones), merged spellings, and for a
  Link a `LinkLookup` port (DB-backed in the app; in-memory in tests).
- `Fits(value, notes)` carries the stored value and what was done to it
  ("trimmed", "https:// added", "phone tidied", "spellings merged"), which the
  review counts. `DoesntFit(reason)` carries the spec's exact reason text.
- `show` renders a stored value for display: thousands separators, the
  column's decimal places or Excel's General (15 significant digits,
  scientific when very small or large), currency symbol, percent, the
  column's date format (V8: taken from the cells' format), Date & time in
  the viewer's time zone (V10 L3).
- `suggest` implements the ordered type table, the 90% rule, "Mostly whole
  numbers", "No saved values", Long text, the choice rules, and the format
  defaults ("2 decimal places, as most cells show", "₹, as most cells show",
  "Shown to the minute, as most cells show", the text-date order).

Inside, one reader class per type sits in a registry keyed by type. That is
an internal seam: the per-type tables in the spec map one-to-one onto
parametrised tests of each reader, but callers never pick a reader.
`ExcelFormat` (hand-rolled, see FRAMEWORK-USAGE) interprets a number-format
code: General, fixed decimals, thousands, zero padding (`00000`), percent,
currency (`"₹"#,##0.00`, `[$₹-4009]`, `[$$-409]`, `[$€-1]`), scientific, and
date and time codes (order, separator, shown precision), and renders
"the text Excel shows" for a number going into Text.

The same `read` is used by the import, by Rows to fix ("Typed text is read as
the import read it": typed text becomes a text `Cell` read with that
column's stored `Reading`), and later by paste and the form.

### 2.2 `imports.spreadsheet`: a file into rows of cells

```python
open_upload(upload: Upload) -> Workbook          # raises Refused(message)
Workbook.sheets -> list[SheetInfo]               # name, hidden, filled-row count
Workbook.default_sheet -> str                    # the spec's choosing rule
Workbook.rows(sheet) -> Sequence[SheetRow]       # SheetRow(number, cells: list[Cell])
```

Three adapters behind it, chosen by content, not by extension:

- **.xlsx**, openpyxl in read-only mode. Two passes in lockstep: one with
  `data_only=True` (cached values, number formats, error cells `t="e"`,
  booleans, dates converted with millisecond rounding) and one with
  `data_only=False`, only to tell a formula with no saved value (value
  `None`, formula present) from a blank cell. **[checked]**: percent cells
  give 0.125 with `0.0%`; currency formats come through as written; `00000`
  is kept as the format; 09:14:59.9999 reads as 09:15:00.000 (openpyxl
  rounds to the millisecond); 14/06/2024 09:45:07.250 keeps its 250 ms;
  `#N/A` reads as an error cell; a formula saved without a value reads as
  `None` with data_only and as its text without; hidden sheets report
  `sheet_state='hidden'`. Reading 50,000 rows × 6 columns takes about 1.2 s
  per pass.
- **.xls**, xlrd with `formatting_info=True`: raw serial numbers and the
  number format of each cell's XF record, booleans, error cells and sheet
  visibility. Dates are converted from the raw serial with the same
  millisecond rounding as .xlsx (xlrd's own `xldate_as_datetime` drops
  milliseconds, so it isn't used). **[checked]**: percent, ₹ and $ formats,
  `00000`, General and date formats are all read.
- **.csv**, the `csv` module: every value is a text cell. Encoding: UTF-8
  with or without a BOM, UTF-16 by its BOM, else Windows-1252 when the bytes
  aren't valid UTF-8. Separator: `csv.Sniffer` limited to comma, semicolon
  and tab, defaulting to comma. (See spec question Q1.)

Refusals, with the spec's exact sentences: over 50 MB; not a spreadsheet;
password-protected (an OLE file holding an `EncryptedPackage` stream, or
xlrd reporting an encrypted .xls) **[checked]**; a sheet over 50,000 filled
rows. Empty rows (no cell holds anything) are dropped and counted for the
"left out" line.

Parsing 50,000 rows takes a few seconds, and the review is recomputed after
every change of choice, so the parsed sheet is cached beside the upload in
storage (compressed JSON of `Cell`s, one file per sheet read). The cache is
private to this module.

### 2.3 `imports.pipeline`: parse → map → check → preview → apply

Callers never see the steps. The interface is four calls:

```python
review(upload, choices: Choices, user) -> Review      # everything the wizard shows
start(upload, choices: Choices, user, typed_count: int | None) -> Import   # or Refused
run(import_id) -> None                                 # the job body
run_again(import_id, user) -> Import                   # or Refused
```

- `Choices` is the complete, serialisable set of what the person chose:
  sheet, header row or none, destination (new table name and module, or an
  existing table), per file column the action (map, skip, add) and its
  settings and `Reading`, mode and match column, display column. The client
  holds it and sends it whole; the server is stateless between steps. A
  missing choice takes its default, so `review(upload, Choices())` returns
  every suggestion.
- `Review` contains the sheet list, the first 10 rows, the chosen header,
  the destination and its ranked alternatives, each column's suggestion,
  reason, samples, fit count, notes and their override buttons, the
  available modes, and the **preview**: the counts line, grouped reasons,
  the left-out line, the undo warning, the Import button label, and whether
  typing the count is required.
- Inside: **map** turns the sheet and choices into planned columns (new
  table) or column mappings (existing table); **check** reads every cell with
  `tables.values.read` and then applies the table's rules through
  `tables.records.TableRules` (§2.5), against the live table for an
  existing destination or an empty one for a new table; **preview** counts
  the outcomes; **apply** (only in `run`) saves through the one row-save
  path. The preview and the apply run the *same* map and check code, so the
  only way their counts differ is the table having changed in between.
- `review` never writes anything: no Import, no record, no sequence value.
  That is how "I cancel" leaves the next record number untouched: records
  get their id from an identity column, and the preview never inserts.

### 2.4 `tables.rights`: who may do what

```python
can(user, right: Right, target: Table | Module) -> bool
require(user, right, target) -> None        # raises Denied → 403, or NotFound → 404 when not viewable
Table.objects.where(user, right)            # QuerySet of tables the user holds a right on
```

Rights (V1): per table `view`, `add`, `edit`, `change_columns`, `own`; per
module `create_tables`; app admin. Viewer, Editor, Owner and Admin are
presets that set several at once. Stored in two fixed tables, `TableRight`
and `ModuleRight`; the app admin is Django's `is_superuser`.

`can` is implemented as a **Django authentication backend** whose
`has_perm(user, "tables.add_records", table)` answers object-level
questions, which is the hook Django provides for object permissions, so code
may also call `user.has_perm(...)`. The backend caches a user's rights for
the request. Rows to fix and imports call `rights` and never read the right
tables themselves. django-guardian (generic object permissions through a
generic foreign key) and `rules` (predicates) were weighed: our rights are a
fixed, small set on two kinds of object, so a backend plus two tables is
simpler and indexable.

### 2.5 `tables.records`: the one row-save path

```python
save_rows(table, drafts: Sequence[Draft], by: User, *, source: Source) -> list[Outcome]
TableRules.for_table(table) / TableRules.for_new(planned_columns)
TableRules.check(draft) -> list[Problem]
```

- A `Draft` is `add(values)` or `update(record_id, values, expected_version)`
  where values are already read (typed Python values keyed by column).
- `save_rows` must be called inside a transaction holding the table's save
  lock (§8). It checks every draft again with `TableRules` (required,
  key and unique against the table and against the other drafts, link
  targets exist), writes the rows, bumps `version`, writes one history entry
  per record with the old and new values and any note ("rounded 3.5 to 4"),
  records `AddedRecord`s when the source is an import, and sends the
  `rows_saved` signal (a Django `Signal`) with the key, unique and link
  values touched, so Rows to fix can recheck waiting rows (§9).
- Outcomes: `Saved(record_id, action, changed: bool)`, `Refused(problems)`,
  or `Conflict(current_version, changed_by)`. An update whose values equal
  the stored ones writes nothing and reports `changed=False` ("unchanged").
- Batches: the import passes 500 drafts at a time and they are written with
  psycopg's pipelined `executemany`; Rows to fix passes one or a group. Same
  function, same rules, so a fixed row and an imported row are saved alike.
- Unique and key columns also have a unique index in the database on the
  normalised value (lower case, all whitespace removed, via an immutable SQL
  function `fb_key(text)`). The index is the last guard against two
  sessions saving the same key at once: a violation on one row is caught in
  a savepoint and that row becomes `Refused("already exists")` (V11).

### 2.6 `tables.schema`: tables and columns at run time

```python
create_table(module, name, columns: Sequence[ColumnPlan], by) -> Table
add_column(table, plan: ColumnPlan, by) -> Column
change_column(column, **changes, by) -> Column   # e.g. add an option, Text → Long text
remove_column(column, by)
trash(table, by) / restore(table, by) / purge(table)
```

Covered in §10.

### 2.7 `rows_to_fix`

```python
list_rows(table, user, filters) -> Page[WaitingRow]
edit(row_id, cells: dict[column_id, str], version, user) -> EditResult     # recheck, and save if it fits and is allowed
save(row_id, version, user) -> EditResult                                  # "Fits now" → Save
group_fix(table, problem, fix, row_ids | ALL, user) -> GroupResult
discard(row_id, reason, user) / assign(row_ids, assignee, user) / comment(row_id, text, user)
export(table, filters, user) -> bytes   # .xlsx
```

Every edit is read with the import's `Reading` for that column, checked with
`tables.values` and `TableRules`, and saved with `save_rows`. Nothing here
writes to a runtime table directly.

### 2.8 `imports.history`

```python
lines(user, *, table=None) -> list[Line]        # table tab, or the admins' app page
download(import_id, user) -> File               # needs edit on the table
undo_warning(import_id, user) -> Warning        # "Sam changed 3 rows since." etc.
undo(import_id, user) -> None                   # or Refused
```

## 3. API layer: Django Ninja, with a generated TypeScript client

**Django Ninja**, not Django REST Framework. DRF is the community's most
common choice, but for this app Ninja is the better fit:

- One schema system. Ninja's request and response schemas are Pydantic
  models that both validate and generate the OpenAPI document, so the
  document can't drift from the code. With DRF the serializers validate and
  drf-spectacular infers the document, and every function-based or custom
  view needs hand-written `@extend_schema` annotations to describe it
  correctly; drift is a known failure.
- Our payloads aren't model-shaped. The review, preview and rows-to-fix
  payloads are computed structures, and records of runtime tables have no
  model at all, so DRF's main strength, ModelSerializer and ViewSets over
  ORM models, mostly goes unused.
- Ninja has session authentication with Django's CSRF check built in
  (`django_auth`, CSRF on by default), and a management command,
  `export_openapi_schema`, to write the document without running a server.
  **[checked]** in the installed package.

Validation layers: Pydantic (through Ninja) for the shape of each request;
Django's own validators for values (`EmailValidator`, `URLValidator`), and
`full_clean()` on fixed models; `tables.values` and `TableRules` for cell
values and table rules.

The React app gets typed calls this way: `manage.py export_openapi_schema`
writes `web/src/api/openapi.json`; `openapi-typescript` turns it into
`schema.d.ts`; `openapi-fetch` makes typed requests and `openapi-react-query`
wraps them as TanStack Query hooks. A check script fails when the generated
file is stale, and the document is validated with an OpenAPI validator in
the test run (an earlier build's generator produced invalid OpenAPI 3.1).

Every operation is on one `NinjaAPI(auth=django_auth)` mounted at `/api/`,
so nothing is reachable signed out except `POST /api/auth/sign-in` and the
CSRF cookie endpoint. Errors use one JSON shape, `{ "message": "<the
spec's sentence>", ... }`, raised as `Refused` in the modules and mapped to
HTTP 409/422/403 by one exception handler.

## 4. Sign-in and users

- A custom user model `accounts.User(AbstractUser)` from the first
  migration, as Django's docs recommend for new projects, with the profile
  settings `time_zone`, `date_order` (day/month or month/day) and `country`
  (ISO code), each blank by default.
- Sign-in with `django.contrib.auth` (`authenticate`, `login`, `logout`) and
  database-backed sessions; the session cookie is HttpOnly and the SPA sends
  the CSRF token from Django's `csrftoken` cookie as `X-CSRFToken`.
- "Falling back to the browser's": the client sends the browser's time zone
  (`Intl.DateTimeFormat().resolvedOptions().timeZone`) and locale with every
  request as headers; `accounts.viewer(request) -> Viewer` resolves profile
  first, then those headers, then UTC / day-month / no country. Every module
  takes a `Viewer`, never the request.
- Users are seeded (admin Siraj, Asha, Sam, Ravi) by `manage.py seed`, and
  `manage.py add_user` adds more (V10 L4). There is no sign-up screen.

## 5. Parsing files

Covered in §2.2. The upload itself: `POST /api/uploads` (multipart) stores
the file with Django's storage API under `uploads/<uuid>/<file name>` and
creates an `Upload` row; the response is `review(upload, Choices())`.
Django spools uploads over 2.5 MB to a temporary file, so a 50 MB file never
sits in memory. The size limit is checked from the uploaded file's size
before parsing, giving "This file is larger than 50 MB." Uploads that never
became an import are removed after 24 hours by a periodic job.

## 6. How a 50,000-row import runs

**In a background job, never in the request.** Pressing Import calls
`pipeline.start`, which, in one transaction:

1. checks what can no longer be done (a mapped column gone, the table
   removed, a right lost) and refuses with the spec's sentence if so;
2. creates the `Import` row (status `queued`) and its `ImportColumn` rows,
   storing every choice;
3. copies the original file into `imports/<id>/<file name>` with the storage
   API;
4. stores the preview's counts and the row numbers it sent to Rows to fix
   (for "N more rows went to Rows to fix", V10 L1);
5. defers the job `run_import(import_id)` with Procrastinate, using the
   lock `table-<id>` for an existing table.

Procrastinate's Django connector defers through Django's own database
connection **[checked]: `DjangoConnector` executes on `connections[alias]`**,
so the job row is part of the same transaction: either the Import and its
job both exist, or neither does.

**Why Procrastinate.** It needs only Postgres (no Redis), is
production/stable, has Django integration with its own migrations and
`manage.py procrastinate worker`, and gives two things this design needs
directly: a per-key `lock` (jobs with the same lock run one at a time, in
order, which is "Waiting for another import" → Queued), and worker
heartbeats with stalled-job detection. django-q2 can also use the database
but polls an ORM broker and has no per-key ordering; Celery needs a broker
(Redis or RabbitMQ). Django 6's Tasks has no production backend in core
(§1).

**Progress.** The job's work happens in one transaction (§7), so progress
can't be written there: no one would see it until the end. The job writes
`done_rows`, `total_rows` and the status `importing` through a **second
Django database alias, `progress`**, pointing at the same database, in
autocommit mode, every 500 rows. **[checked]**: a second alias is a separate
connection; it sees the progress writes at once and none of the main
transaction's work. In tests, Django recognises both aliases as one
database and creates it once. The browser polls `GET /api/imports/<id>`
every second while the status is queued or importing and shows "<n> of
<total> imported".

To avoid the two connections waiting on each other, the main transaction
never updates the `Import` row until its very last statement (setting
status `done` and the counts). Inserting `AddedRecord` and `RowToFix` rows
that reference the Import only takes a `KEY SHARE` lock on it, which a
progress `UPDATE` of non-key columns doesn't wait for.

**Closing the browser** changes nothing: the job runs in the worker, and the
summary is on the history line.

## 7. Transactions: nothing half-done

**One import, one transaction.** `run_import` does all of this inside one
`transaction.atomic()`:

1. take the import's run lock and, for an existing table, the table's import
   lock (§8);
2. re-check rights and that every mapped column still exists;
3. for a new table, create the `Table` and `Column` rows and the runtime
   table (DDL is transactional in Postgres, so the table is invisible to
   others until commit);
4. for an added column, `ALTER TABLE ... ADD COLUMN`;
5. re-plan every row against the table as it is now (map and check again),
   then save in batches through `save_rows`;
6. create the `RowToFix` rows;
7. update the `Import` row: counts, status `done`.

If anything fails, the whole transaction rolls back: no records, no table,
no column, no row to fix. Then, outside it, the job sets the status
`interrupted` with "stopped because" through the `progress` connection:

- the name was taken first → a unique-violation on `(module, lower(name))` of
  live tables → "Purchasing already has a table called Suppliers.", and the
  line offers "Import into Suppliers" (only when the person can view it,
  V13);
- a mapped column gone, the table removed, or a right lost since pressing
  Import → the spec's sentence;
- anything else (including the test's forced failure) → "The server stopped
  during the import. Nothing was saved." (V10 L2).

**A crash** (the worker process killed, the machine restarted) also rolls
back, because Postgres aborts a transaction whose connection dies. Nothing
then writes "interrupted", so it is detected instead: the job holds a
transaction-level advisory lock on its import's run key for as long as it
runs, and Postgres releases it when the connection dies. A line is
interrupted when its status is `importing` and a `pg_try_advisory_lock` on
that key succeeds (and is released at once), because then no process is
running it. This is checked when history lines or an import's
status are read, and by a periodic Procrastinate job every minute, and the
stalled Procrastinate job is then marked failed so it isn't retried. The
check doesn't depend on heartbeat timing.

**A forced failure** for the scenario "An interrupted import": `run_import`
calls a fault hook after each saved row; tests replace it to raise after row
5,000. In development, `FEATHERBASE_FAIL_IMPORT_AFTER_ROW=<n>` sets the
same hook, honoured only when `DEBUG` is on, so "force a failure
mid-import" can be tried in the browser.

**Run again** re-queues the same Import row (status `queued`, a new job,
the same stored file and choices); `start`'s checks run first, so "Notes no
longer exists in Products; start a new import." refuses it. Once done, the
line no longer offers Run again.

**A row is never half-saved.** A row is one `INSERT` or `UPDATE` of one
runtime-table row plus its history entry, written by `save_rows` in the
caller's transaction. A row that can't be saved whole is `Refused` before
anything is written for it (and a database-level refusal is caught by a
savepoint around that row, so the rest of the batch is unaffected and the
row goes to Rows to fix with its reason).

## 8. Versions and concurrency

**Advisory locks**, one module, `tables.locks`, using the two-integer form
`(namespace, id)` so keys can't collide:

| Lock | Taken by | Kind | Others see |
|---|---|---|---|
| import lock `(1, table_id)` | the import job | exclusive, transaction-level, waits | — |
| | column changes, undo | shared, **try** | "An import into Products is running; try again in a moment." at once |
| | row saves (rows to fix, later the grid) | shared, waits up to 3 s (`SET LOCAL lock_timeout`) | then the same sentence, with the edit kept (V10) |
| run lock `(2, import_id)` | the import job | exclusive, transaction-level | used by crash detection |

Shared row-save locks don't block each other, so two fixers work at once;
they are ordered by Postgres row locks and the unique indexes.

**Two imports into one table** are serialised twice: by Procrastinate's
job lock (so the second shows Queued), and by the advisory lock (so even a
Run again or a second worker can't overlap).

**Two new-table imports with one name**: the second blocks on the unique
index until the first commits, then fails → interrupted with "Purchasing
already has a table called Suppliers."

**A table changed after the preview.** The preview's outcome is not
trusted at import time. The job re-plans every row under the import lock,
against the live columns and the live key index, and matches update rows
to records then, not from the preview. So a rule added since (Email made
required) sends the extra rows to Rows to fix; the summary compares the
job's set of row numbers sent to fix with the stored preview set and says
"2 more rows went to Rows to fix because the table changed after the
preview". Only the cases that make the import impossible refuse it (V6).

**Record versions.** Every runtime row has `version`, starting at 1. Every
update is `UPDATE ... SET ..., version = version + 1 WHERE id = %s AND version
= %s`. An import update reads the version under the import lock and uses
it, so it can't lose a concurrent write. A waiting row has its own
`version`: a fix sends the version it was edited from, and a mismatch
returns `Conflict` with the current row and the name of who saved it:
"Asha changed this row while you were editing it. Your change wasn't
saved."

## 9. Rows to fix

A waiting row stores its original cells (by file column), its current cells
(by table column, as typed text), the action and matched record, its
problems, its status and version. Its value is re-read from the current
text each time it is checked, with the import's stored `Reading` for that
column, or the editor's own settings for a column the import didn't fill.

Rechecks happen after each edit, after a group fix, and on the
`rows_saved` signal: when a save touches a key, unique or link value,
waiting rows in that table (and in tables linking to it) that had a problem
on that value are checked again. A row that now fits shows "Fits now" with
Save and is never saved by itself. A corrected key in an update row is
matched again on the import's match column. A second file row with the same
key keeps "is also in row <n>" until its key is changed (V15).

"Fixing while an import runs": the edit is saved to the waiting row first,
in its own short transaction, so it is kept; then the record save takes
the shared lock with a 3-second timeout, and on timeout returns "An import
into Suppliers is running; try again in a moment."

## 10. Runtime tables and columns, created safely

Each table is a real Postgres table `t_<table id>`; each column is
`c_<column id>`. **Identifiers are built only from integer ids**, never
from anything a person typed: names live in the `Column` and `Table` rows.
The SQL is composed with psycopg's `sql.Identifier` and `sql.SQL`, and all
values are bound parameters. **[checked]**: composed SQL runs through
Django's `connection.cursor()` and inside `transaction.atomic()`. One private
module, `tables/_runtime_sql.py`, is the only place that writes SQL for
runtime tables; `schema` and `records` call it.

| Type | Postgres column |
|---|---|
| Text, Long text, Email, URL, Phone, Single choice | `text` (the 255-character limit of Text is a rule in `values`, so "Make Notes Long text" changes metadata only) |
| Multiple choice | `text[]` |
| Whole number, Number, Currency, Percent | `numeric` (values are already rounded to 15 significant digits; no float, so 1.23E-16 isn't lost) |
| Yes/No | `boolean` |
| Date | `date` |
| Date & time | `timestamptz(3)` |
| Link | `bigint REFERENCES t_<other>(id) ON DELETE RESTRICT` (V2) |

Every runtime table also has `id bigint GENERATED ALWAYS AS IDENTITY`,
`version`, `created_at`, `created_by`, `updated_at`, `updated_by`. A unique
or key column gets `CREATE UNIQUE INDEX ... (fb_key(c_<id>))` for text-like
types, or on the value for numbers and dates.

**Why not dynamic Django models with the schema editor.** Django's app
registry is process-wide and built at start-up. Models created at run time
would have to be rebuilt in every web and worker process whenever any
table's columns change, can leak into the migration autodetector, and
expression indexes and cross-model foreign keys between them need the same
hand-built definitions anyway. The schema editor's value is turning model
fields into DDL; our type mapping is the short table above. Quoted SQL from
ids is the smaller, safer surface, and it is tested directly (names with
quotes, spaces and SQL in them never reach SQL).

**Removing and trashing.** A trashed table keeps its runtime table; it is
hidden from every list and refused by every entry point except restore.
Purging drops `t_<id>` and sets `Import.table` to null (the line keeps its
table name). Removing a column drops `c_<id>`; `ImportColumn` keeps the
header and name, so "Notes no longer exists in Products" can be said.

## 11. Where original files are stored

Django's storage API (`STORAGES["default"]`, a `FileSystemStorage` under
`var/media/` in development; any Django storage backend later, such as S3,
without code changes). Uploads live under `uploads/<uuid>/`; an import's
original file under `imports/<import id>/<file name>`, copied byte for
byte and kept forever, also after the table is purged. Files are never
served from a public media URL: "Download file" is an API operation that
checks the edit right and returns a `FileResponse` with the original name.

## 12. Permissions at every entry point

Every operation runs `rights.require` on the table or module it touches
before doing anything else, and list operations filter with
`Table.objects.where`:

| Entry point | Right needed |
|---|---|
| Upload, review | signed in; destinations listed are tables the user can add to or edit (search too), and modules where they can create tables |
| Review with an existing table | add or edit on it; "Add as a new column" only with change_columns; modes limited by add and edit |
| Start, run again | the same rights for what the choices do; checked again by the job when it starts |
| Imports tab | view; "Download file" needs edit |
| App Imports page | admin |
| Undo | the importer, the table's owner, or an admin |
| Rows to fix: see, comment | view |
| Fix, discard, assign; be an assignee | add or edit; Save needs add (for add rows) or edit (for update rows); group fixes that change a column need change_columns |
| Records view and record panel | view |
| Trash and restore | own, or admin |

A table the user can't view answers 404, not 403, so its existence isn't
revealed. The one exception is the name-taken sentence for a new table
(V13). Tests cover each row of this table through the HTTP API.

## 13. Tests and traceability

- **pytest + pytest-django.** Unit tests for `values`, `ExcelFormat`,
  `suggest` and the file adapters need no database. Pipeline, records and
  rows-to-fix tests use the database inside a rolled-back transaction
  (DDL included). Tests that need real commits (the job, the progress
  connection, two sessions at once, crash detection) use
  `django_db(transaction=True)` and a fixture that drops runtime tables
  afterwards; the job is run by a real Procrastinate worker in-process with
  `run_worker(wait=False)`.
- The test database is `fb2_django_t_main` (`DATABASES[...]["TEST"]["NAME"]`),
  created and dropped by pytest-django.
- Test files are generated in code (XlsxWriter for .xlsx with cached formula
  values; openpyxl for formulas saved without values; xlwt for .xls;
  msoffcrypto-tool for a password-protected workbook), as tasks.md asks.
- **Each scenario has a test named after it:** a marker,
  `@scenario("A workbook with one sheet")`, on a test named
  `test_a_workbook_with_one_sheet`. Playwright tests use the scenario name as
  the test title. `scripts/trace.py` reads every scenario in
  `openspec/changes/*/specs/**/spec.md`, collects markers and Playwright
  titles, and fails on a scenario with no test, or a test naming no
  scenario (technical tests are marked `@technical("...")` and listed
  separately).
- **Playwright (TypeScript)** runs against Django serving the built React
  app plus a worker, on ports the OS chooses, one spec file per slice's
  "Try it".

## 14. The front end

React 19 + Vite + TypeScript, TanStack Router (code-based routes) and
TanStack Query, **Tailwind CSS v4 with shadcn/ui** components (Button,
Input, Select, Dialog, Table, Tabs, Badge, Checkbox, RadioGroup, Tooltip,
Popover, Command for searching tables). Contrast is checked against WCAG AA,
since shadcn's defaults failed it in two earlier builds.

Screens: sign in; profile settings; a module and table list; the import
wizard (File → Header row → Destination → Columns, or Map and mode →
Preview → Done), following `prototype.html`; the read-only table view with
the tabs Rows, Imports and Rows to fix (<n>); a read-only record panel with
values, history and comments; the app Imports page (admins); the trash.

In development Vite serves the app with a proxy from `/api` to Django; for
the e2e suite and a single-port run, `pnpm build` output is served by Django
(WhiteNoise for assets, one catch-all view for the SPA's routes).

## 15. Fixed tables (Django models)

Following `data-model.md`; only additions are noted.

- `accounts.User`: plus time_zone, date_order, country.
- `tables.Module`; `tables.Table` (module, name, owner, key column, display
  column, trashed_at, trashed_by; names unique per module among live tables,
  ignoring letter case); `tables.Column` (table, position, name, type,
  required, unique, options, decimal places, currency, date format, time
  shown to, link to, default); `tables.TableRight`, `tables.ModuleRight`;
  `tables.RecordChange` (history: table, record, version, by, at, kind,
  changes as JSON, note, import); `tables.Comment` (on a record or a waiting
  row).
- `imports.Upload` (temporary); `imports.Import` (as data-model.md, plus
  done_rows, total_rows, preview_fix_rows, job id); `imports.ImportColumn`
  (plus the full `Reading` as JSON); `imports.AddedRecord`.
- `rows_to_fix.RowToFix` (as data-model.md, plus version, updated_by,
  updated_at).

## 16. What this design leaves for later

Automations (task 7.3) wait until they exist; the preview and job have a
place for them (a `table automations` step that is empty today). The grid,
the table designer beyond the review screen, and sign-up are out of scope.
