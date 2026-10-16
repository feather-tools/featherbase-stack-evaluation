# Featherbase v2 — Django build

The Import change (`openspec/changes/import-excel-or-csv`) built on Django 6.1,
Django Ninja and Procrastinate, with a React 19 front end. How it is built:
[`design.md`](openspec/changes/import-excel-or-csv/design.md); what comes from
the framework and what is hand-rolled: [`FRAMEWORK-USAGE.md`](FRAMEWORK-USAGE.md);
open spec questions: [`docs/spec-questions.md`](docs/spec-questions.md); the dated
log: [`docs/progress.md`](docs/progress.md).

## Set up from a fresh clone

You need Python 3.14 and [uv](https://docs.astral.sh/uv/), Node 24 with pnpm, and
Postgres 17 with a login that can create databases.

```sh
cp server/.env.example server/.env        # then fill in the database login
(cd server && uv sync && uv run python manage.py migrate && uv run python manage.py seed)
(cd web && pnpm install && pnpm exec playwright install chromium)
npm ci                                    # the pinned OpenSpec CLI
```

`seed` creates the demo users, all with the password `featherbase`: **siraj**
(Siraj, the app admin), **asha** (can create tables in Purchasing), **sam** and
**ravi**, and the modules Purchasing and Sales. `manage.py add_user` adds more;
there is no sign-up screen.

## Run it

```sh
python3 scripts/dev.py
```

It starts Django, two Procrastinate workers (imports, and the maintenance queue:
the liveness sweep every minute and the hourly upload cleanup) and the Vite dev
server on ports the OS chooses, and prints the URL (set `API_PORT` / `WEB_PORT`
to fix them). Ctrl-C stops them all. Imports run in the worker, so it must be
running for an import to finish.

## Test

```sh
./scripts/check.sh      # everything below, in order (about seven minutes; pytest is about five, the browser tests two)
```

| Command | What |
|---|---|
| `npx openspec validate --all --strict` | the spec is well formed |
| `python3 scripts/trace.py [--list]` | every scenario of a finished task has a test named after it, and every test names a scenario or a technical reason |
| `cd server && uv run pytest -q` | server tests, on a throwaway database `fb2_django_t_<hash of this checkout>`, created and dropped by the run |
| `cd web && pnpm typecheck` | TypeScript |
| `cd web && pnpm e2e` | Playwright browser tests, against Django serving the built app and a real worker, on their own database (`…_e2e`) and OS-chosen port |
| `cd web && pnpm gen:api` | regenerate the typed client from Django Ninja's OpenAPI |

## Try each slice

### Slice 1: a clean workbook becomes a table

1. `cd server && uv run python -m tests.make_file suppliers-40 /tmp/suppliers.xlsx`
   writes a clean 40-row workbook with Name, Code, Rating, Active and Since.
2. Sign in as **siraj** and choose **Import from Excel or CSV** on Purchasing.
3. Upload `suppliers.xlsx`. It has one sheet, so you go straight to the header row:
   row 1 is chosen.
4. **Next**: a new table **Suppliers** in Purchasing is chosen. Rename it if you like.
5. **Next**: each column shows its suggested type and why (Name and Code Text,
   Rating Whole number, Active Yes/No, Since Date), its first three values and
   "all 40 fit". Try changing a type and see the samples and count change.
6. **Preview import**: "40 will be added", and the button reads "Import 40 rows".
7. **Import 40 rows**: the line shows Queued, then Done with "40 added".
   **Open table** shows the 40 records.

Known gaps at this point: existing tables, history and undo come in later slices. .csv files are read; an old
.xls or a password-protected workbook is refused with the spec's sentence.

### Slice 2: every value type

1. `cd server && uv run python -m tests.make_file value-types /tmp/values.xlsx`
   writes 20 suppliers with 12.5% cells, ₹ amounts, text dates, a City spelt
   "Chennai" and "chennai", web addresses without https:// and local phone numbers.
2. Upload it as **siraj** on Purchasing, and go on to the columns.
3. Check each column's type and note: Discount "Percent cells"; Amount "₹, as most
   cells show"; Since "Text dates read as day/month" with Change; City "chennai and
   Chennai merged as Chennai" with Keep them apart, and its options; Website
   "https:// added to 10 links" with Keep as written; Phone "20 phone numbers
   tidied" and "Phones without a code read as India (+91)" with Change.
4. Try the overrides: change Since to month/day (10 of 20 don't fit, with "isn't a
   date in month/day order"), keep the links as written, choose Sri Lanka for the
   phones (044-2345 6789 becomes +94 44 2345 6789).
5. Preview and import, then open the table: 8.0%, ₹1,250.50, 25/12/2020, Mumbai,
   https://supplier1.in and +91 98000 40001 on the first row.

### Slice 3: messy files and the review

1. `cd server && uv run python -m tests.make_file messy-suppliers /tmp/messy.xlsx`
   writes a workbook with a "Read me" notes sheet, a hidden "Archive" sheet, and a
   "Suppliers" sheet with the title "Supplier list 2026" above its header and the
   code SUP-007 on sheet rows 10 and 23.
2. Upload it as **siraj**: the sheet step chooses Suppliers and marks Archive hidden.
3. The header step chooses row 3, under the title; click another row, then row 3 again.
4. If a table with matching columns exists, it is chosen; choose **A new table** and
   rename it. A taken name is refused here, with "Import into <table>".
5. On the columns, tick **Key column** on Code: "1 repeated key", and records show as
   Supplier name. Make a column Required, Unique or a Link to another table; click
   "<n> of <m> don't fit" to see the rows.
6. Preview: "29 will be added · 1 will go to Rows to fix" with "Code: is also in row
   10 (1)".

Known gaps: importing into an existing table is slice 5 (it is chosen and refused, Q18).

### Slice 4: rows to fix

1. `cd server && uv run python -m tests.make_file suppliers-to-fix /tmp/to-fix.xlsx`
   writes 20 suppliers: Rating "n/a" on rows 5 and 9, Quantity 3.5 and 2.5 on rows 7
   and 12, no Supplier name on row 15, and a City "Pune".
2. Import it as **siraj** into a new table, with Supplier name **Required** ("1 blank
   in a required column"). Preview: "15 will be added · 5 will go to Rows to fix".
3. After "15 added · 5 sent to Rows to fix", follow the link: the table's **Rows to fix
   (5)** tab, with each problem cell marked and its reason; hover a changed cell for
   the file's value. Filter by import, problem or status.
4. Type 3 into row 5's Rating: it joins the table. Type "three" to see it stay.
5. **Round all 2**, then **Fill all with…** "Unknown" (or select rows first to fill
   only those). **Discard** asks for a reason; Discarded rows are under that status.
6. **Export** downloads what is left as .xlsx, with the file's columns.

Known gaps: assigning and comments (7.1), and the import history tab and undo (6). While an import into a table runs, a fix waits up to 3 s, then
says "An import into <table> is running; try again in a moment." and keeps the edit.

### Slice 5: into an existing table

1. `cd server && uv run python -m tests.make_file products /tmp/products.xlsx` and
   `… price-list /tmp/price-list.xlsx`. Import products.xlsx as a new table with
   **Key column** on Code.
2. Upload price-list.xlsx: its columns match, so the destination is that table.
   The columns step maps each file column to the table column with its name, with
   **Update matching rows** chosen and rows matched on Code.
3. Preview: "10 will be updated" and "10 rows will be updated. Undo can't restore
   their old values." Import, then open the table: P-104's price is 41, and its
   blank Discount kept 5. Its history holds only the price.
4. `… suppliers-cities /tmp/a.xlsx` and `… suppliers-pune /tmp/b.xlsx`: import the
   first as a new table (key Code; City becomes a choice of Chennai and Mumbai), then
   the second into it with **Update matching rows and add the rest**: 2 rows with
   Pune wait ("City: “Pune” isn't one of the options"); in Rows to fix, **Add Pune
   as an option** adds them.
5. More than 1,000 updates must be typed before Import starts.

### Slice 6: history and undo

1. Import `… suppliers-40 /tmp/s.xlsx` as a new table, open it, and choose the
   **Imports** tab: the line shows the file, who, when ("14 Oct 16:05", with the
   year when it isn't this one), "40 added" and Done, with **Download file** for
   whoever can edit the table.
2. **Undo**: "This removes <table> and its 40 rows." Confirm, and you land on
   **Trash**, where **Restore** brings the table back with its rows and its Rows
   to fix; its line now says "Undone by Siraj, 14 Oct 16:05". A table restored
   onto a name taken meanwhile comes back as "<name> (2)" and says so.
3. Undo an import into an existing table: it removes the rows it added, says how
   many it updated, and discards its waiting rows ("import undone"). Rows of
   another table linking to them refuse it: "3 rows of Orders link to rows this
   import added."
4. **Remove table** on a table's page, then the admin's **Imports** page: its
   imports are still there, marked "table removed".

### Slice 7: people, rules and size

There is no rights screen yet: give rights with
`cd server && uv run python manage.py grant sam "Products" Viewer` (presets
Viewer, Editor, Owner, or rights such as `view,add`).

1. Grant Sam view-only on a table and sign in as sam: the table opens, but the
   import's destination step never offers it, nor "A new table" (he can't create
   tables in Purchasing).
2. `… suppliers-50000 /tmp/big.xlsx`: import it and watch "11,500 of 50,000
   imported" climb; about 12 seconds on a laptop.
3. Start the app with `FEATHERBASE_FAIL_IMPORT_AFTER_ROW=5000
   FEATHERBASE_FAIL_IMPORT_FILE=fail-mid-import.xlsx python3 scripts/dev.py`
   (development only), make `… suppliers-10000 /tmp/fail-mid-import.xlsx` and
   import it: "Interrupted", "The server stopped during the import. Nothing was
   saved.", **Run again** → "10,000 added".
4. In Rows to fix: filter by an import and **Assign the rows from <file> to…**
   Asha (only people who can fix those rows are listed); she finds them under
   **Assigned to me**. Anyone who can view the table can comment on a row.
5. While an import into a table runs, **Add column** on it is refused: "An import
   into <table> is running; try again in a moment."

