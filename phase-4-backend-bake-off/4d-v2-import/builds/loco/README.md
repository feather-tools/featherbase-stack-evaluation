# Featherbase v2 — Import from Excel or CSV (Loco build)

The Import change built on **Loco 1.2.0** (Rust), SeaORM 2, Postgres 17, Loco's
Postgres job queue, and a React 19 + Vite SPA with Tailwind CSS v4 and
shadcn/ui. The app is in `featherbase/`; the spec is in `openspec/`
(design: `openspec/changes/import-excel-or-csv/design.md`; framework choices:
`FRAMEWORK-USAGE.md`; spec questions: `docs/spec-questions.md`; log:
`docs/progress.md`).

## Setup from a fresh clone

Needs: Rust (rustup; `rustup component add rustfmt clippy`), Postgres 17,
Node via mise with pnpm, and a Postgres role that may create databases.

```sh
cd featherbase
export DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DBNAME   # e.g. source your env file
./scripts/write-local-config.sh          # writes config/development.local.yaml (gitignored)
(cd frontend && pnpm install && pnpm build)
cargo loco db migrate && cargo loco db seed
cargo loco start --all                   # server + import worker + scheduler; PORT=… to change 5150
```

`cargo loco start` alone runs neither the import worker nor the scheduler; use
`--all`. Open http://localhost:5150. For frontend work, `cd frontend && pnpm
dev` (proxies `/api` to `PORT`).

Seeded people (password `12341234` for all): **siraj@example.com** (admin),
**asha@example.com** (can create tables in Purchasing), **sam@example.com**
and **ravi@example.com** (no rights yet). Add more with
`cargo loco task user:create email:… name:… password:…`. Modules: Purchasing,
Sales.

To try an interrupted import by hand: start with `FAIL_IMPORT_AFTER_ROW=5000`.
A worker that stops responding is given up on after `IMPORT_STALL_SECONDS`
(default 120): its line becomes Interrupted and Run again is offered. An
import whose table another import holds goes back to the queue instead of
holding a worker.

## Tests

```sh
cd featherbase
DATABASE_URL=… ./scripts/test.sh          # creates fb2_loco_t_<run>, runs cargo test, drops it
cargo clippy --all-targets -- -D warnings
```

Scenario tests are named after the spec's scenarios: a module per requirement,
a function per scenario (`tests/spreadsheet_import/choose_a_file.rs` →
`a_workbook_with_one_sheet`). Test files are generated in code
(`tests/support/workbooks.rs`). `cargo test` also regenerates the TypeScript
bindings in `frontend/src/bindings/`.

## Try each slice

**Slice 1 — a clean workbook becomes a table.** Sign in as Siraj; in the
sidebar under Purchasing choose "Import a file…"; upload a 40-row
suppliers.xlsx with Name, Code, Rating, Active and Since. One sheet, so you go
straight to the header row (row 1). Next: a new table "Suppliers" in
Purchasing. Next: each column with its suggested type, reason, three samples
and "all 40 fit". Preview: "40 will be added", button "Import 40 rows". Import:
"40 added", then "Open table" shows the 40 records.

**Slice 2 — every value type.** Import a sheet with 12.5% cells, ₹ amounts,
text dates, "chennai", "acme.in" and "044-2345 6789". The columns show
Percent ("Percent cells", 12.5%), Currency (₹, as most cells show), Date
("Dates written as text read as day/month" + Change), Single choice
("chennai and Chennai merged as Chennai" + Keep them apart), URL ("https://
added to n links" + Keep as written) and Phone ("n phone numbers tidied",
"Phones without a code read as India (+91)" + Change).

**Slice 3 — messy files and the review.** Upload a workbook with a title row
and a hidden sheet: the visible sheet is chosen, the hidden one listed as
hidden; row 3 is the header (click another row to change it); rename the
table; tick Key on Code and see "1 repeated key". A .csv reads every value
as text; an .xls is refused with a way forward. Choosing an existing table is
shown but importing into it arrives in slice 5.

**Slice 4 — rows to fix.** Import a file with "n/a" ratings, blank names and
a 3.5 in a Whole number column: the preview says "n will be added · m will go
to Rows to fix" with the reasons grouped. After the import, "m sent to Rows
to fix" opens the table's Rows to fix tab: fix a row with Fix (it joins the
table when it fits), use "Round all", "Fill all with…" (all or the selected
rows), Discard with a reason, and "Export the list".

**Slice 5 — into an existing table.** Import a price list into Products: it
is chosen because its columns match, "Update matching rows" on Code is
chosen, the preview says "10 will be updated" with "Undo can't restore their
old values", and after the import only the prices changed (a blank Discount
kept its value). Import suppliers with "Pune" into a table whose City has
fixed options and use "Add Pune as an option" in Rows to fix. Each file
column can go into another column, be skipped or be added as a new one.

**Slice 6 — history and undo.** Open a table's Imports tab: each import with
its file, who, when, counts and status; "Download file" for people who can
edit it. Undo the import that created a table ("This removes Suppliers and
its 40 rows."), find it under Trash and Restore it. Remove a table and find
its imports on the Imports page (admins), marked "table removed".

**Slice 7 — people, rules and size.** Someone without rights doesn't see a
table among the destinations; people who may only add or only edit get
"Add every row" or "Update matching rows" only. Assign waiting rows and
comment on them. Import 50,000 rows and watch the count. Start the server
with `FAIL_IMPORT_AFTER_ROW=5000`, import, see "Interrupted"; restart
without it and press "Run again".

## Browser tests

```sh
cd featherbase
DATABASE_URL=… ./scripts/e2e.sh          # builds, creates fb2_loco_t_e2e_<run>, starts the server on a free port, runs frontend/e2e, drops it
```
Playwright 1.63.0 uses the Chromium already installed under
~/Library/Caches/ms-playwright (revision 1243); nothing is downloaded.
