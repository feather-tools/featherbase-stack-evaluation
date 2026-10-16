# Verification 1: v2-loco, slice 1 (a clean workbook becomes a table)

Checked: `featherbase-stack-implementations/v2-loco`, commit **fa2482d**, cloned
fresh into a scratch folder. I never wrote to the builder's checkout and never
used the `fb2_loco` database (one accidental connection, see the end).
Spec: the clone's `openspec/` (tasks.md section 1). Context: design.md,
FRAMEWORK-USAGE.md, README, docs/progress.md, docs/spec-questions.md, the Loco
design review (items 1–24) and decisions V1–V11. Stack: Loco 1.2.0, rustc
1.99.0, Postgres 17, Node 24.12 / pnpm 10.12. Date: 2026-10-03, 09:50–10:30 IST.

Method: I followed the README from scratch. Then I ran slice 1's Try it and the
rights checks in a real Chromium with real clicks (Playwright `click()` and a
`filechooser` upload). I made my own workbooks with openpyxl (formats, 50,000
rows, near-duplicate keys, 500,000 styled empty rows) and also uploaded an
`.xls` file, a non-spreadsheet and the review files. I read stored values with
read-only psql against my own `fb2_loco_t_v1chk`. I ran 18 one-at-a-time
sabotages through `scripts/test.sh`, killed the server with `kill -9` partway
through a 50,000-row import, raced two imports for one table name, and ran five
50,000-row imports at once.

## Verdict: ACCEPT

Slice 1 does what its scenarios promise, and it holds up under pressure:
- **Try it, end to end in the browser.** Upload goes straight to the header
  step. Row 1 is chosen as the header. The destination is "Suppliers" in
  Purchasing. Each column shows its type, its reason, three samples and
  "all 40 fit". The preview says "40 will be added" with the button "Import 40
  rows". The result is "40 added", and Open table shows 40 records.
- **Tests.** Every slice-1 scenario has a test named after it that asserts its
  THEN, with the exact wording.
- **Sabotage.** 12 of 18 sabotages turned a named test red, including every
  behaviour the brief listed except sheet choice (a slice-3 scenario) and one
  key-space character (K5).
- **Stored values read back exactly.** `12.345` is kept, ₹ is stored with 2
  places, `00043` keeps its zeros (Adonis lost them here), and
  `09:45:07.250 IST` keeps its milliseconds.
- **Crash, race and forced failure leave nothing half-done.**
  - `kill -9` partway left no table, no columns and no added records. On the
    first read after the restart the line said "The server stopped during the
    import. Nothing was saved."
  - The name race was serialised: one table, and the other line was
    Interrupted with "Purchasing already has a table called Race."
  - The forced failure rolled back cleanly.
- **Design-review items 1–4, 9–13, 16, 21 and 24 are in the code, not just in
  design.md.** Items 5 and 6 are in, apart from small gaps noted under them.

No finding loses or changes data. The three Medium findings cover behaviour
whose scenarios belong to later slices, but each is visible today:
- **K1:** a preview with misfit rows still offers Import, and the run then
  stops with a stand-in message.
- **K2:** the review tells a person who has no right to a table its name, and
  offers it as a destination.
- **K3:** the screen and the refusal message say ".csv", but CSV isn't read.

Fix K1, K2 and the two weak tests in K5 before slice 2's checkpoint. K3 belongs
with slice 3.

## Findings

Severity: High = wrong or lost data, or a slice-1 flow a person cannot
complete. Medium = a documented promise not kept, a rights leak, or a flow
that leads to a failure. Low = cosmetic, advisory or test-quality.

### K1 (Medium): The preview offers an import the run then refuses

- **Steps:** as Siraj, upload `suppliers-messy.xlsx` (review files) → header
  row 3 → new table → Columns shows Rating "2 of 40 don't fit" → Preview.
  The same happens with a Key column holding repeated keys
  (`keys.xlsx`, Key on Code: "3 repeated keys", "1 blank in a required
  column").
- **Expected:** until Rows to fix exists (slice 4), a preview with rows that
  don't fit should block, with its reason (Adonis used "n rows don't fit yet;
  fix them in the file first."). It should not offer an import that can only
  fail.
- **Actual:**
  - The preview says "38 will be added · 2 will go to Rows to fix" and lists
    "Rating: isn't a whole number (2)".
  - **Import 38 rows is enabled.** Pressing it gives "Interrupted — Some rows
    don't fit, and Rows to fix isn't built yet in this version."
  - The rollback is clean: no `t_3`, no table row.
- **Why:** `review::blocking` doesn't count misfit rows, so `can_import` is
  true. `run.rs` then stops after writing every batch (`if sent_to_fix > 0`).
- **Fix:** add the misfit count to `blocking` in slice 1; remove it in slice 4.

### K2 (Medium): The review names, and offers, a table the person can't see

- **Steps:** Sam (no rights) or Asha (only Purchasing, no right on Siraj's
  table) uploads `suppliers.xlsx` and starts in Purchasing, where Siraj's
  "Suppliers" exists.
- **Expected:** design.md §9 says "A table I can't view is 404, so its
  existence isn't leaked". Sam, who can't create tables, should be told that
  first. "Import into Suppliers" must not be offered to someone who can't add
  to it.
- **Actual:**
  - The destination step shows "Purchasing already has a table called
    Suppliers." to both of them.
  - The review JSON carries `existing_offer: {id: 1, name: "Suppliers"}`.
  - `GET /api/tables/1` answers 404 for Sam, so the review contradicts the
    endpoint.
  - The server does refuse Sam's start: 400 "You can't create tables in
    Purchasing.", and his module list is empty.
- **Note:** names are unique per module whatever the rights, so some message
  is unavoidable. Whether it may name the table is a spec question for the
  owner. The offer of the table's id is not.

### K3 (Medium): CSV is promised but not read

- **Steps:** upload `orders.csv` (review files), or a three-line
  `Name,Code` CSV.
- **Expected:** the spec's "The app MUST accept an .xlsx or .csv file". The
  upload area reads "Drop an .xlsx or .csv file here", and design.md §4 and
  FRAMEWORK-USAGE list "CSV: the `csv` crate".
- **Actual:** 400 "This file isn't a spreadsheet. Upload an .xlsx or .csv
  file.", which tells the person to upload what they just uploaded.
  - `workbook.rs` has only `Kind::Xlsx`.
  - The `csv` crate is in Cargo.toml but nothing uses it.
- The scenario "A .csv file" is task 3.1, so this isn't a slice-1 failure, but
  the screen and the message are wrong today. Either build it, or say
  ".xlsx" until slice 3.

### K4 (Low): The tests need the frontend built, and the README doesn't say so

- **Steps:** on a fresh clone, run `./scripts/test.sh` (README › Tests) before
  building the frontend.
- **Actual:** 35 of 46 integration tests fail with "one of the static path are
  not found, Folder `frontend/dist`". `config/test.yaml` keeps the `static`
  middleware with `must_exist: true`.
- After `pnpm build`, all 74 pass. Either say so in README › Tests or disable
  `static` in the test config.

### K5 (Low): Two tests can't fail for the reason they exist

- **`normalise_key` (design review item 12).**
  `every_key_space_is_removed_and_letter_case_ignored` loops over the
  implementation's own `KEY_SPACES`. Removing NBSP from that list (S4) left
  all tests green, and "SUP 002" and "SUP002" would then no longer collide.
  The test should spell out the characters itself; it's already done for
  İ/i̇.
- **Sidecar fallback (item 16).** `disagreeing_positions_fall_back_to_general`
  stays green with the fallback switched off (S16). A cell the sidecar didn't
  see gets style 0 (General) either way. The test needs a mismatch where the
  sidecar would otherwise attribute a real format, for example positions
  shifted by one.

### K6 (Low): The destination step needs two clicks after a rename, and starting from a locked module shows the wrong module

- **Name taken, then renamed.** The name is applied `onBlur`, and Next is
  disabled while the problem shows.
  - A person types a new name and clicks Next. The first click only blurs the
    field and clears the problem, so a second click is needed (reproduced
    with a real mouse click).
  - After a rename the note still says "Named from the file".
- **Started from a module I can't create tables in.** Asha opens
  `/import?module=2` (Sales) by URL; the sidebar correctly offers import only
  under Purchasing.
  - The module select shows "Purchasing" (its only option), but the note says
    "in Sales" and the preview says "You can't create tables in Sales." with
    Import disabled.
  - She can't choose Purchasing, because it already looks selected. Default
    to the first module she may create in, as `resolve` already does when no
    module is given.

### K7 (Low): A 404 shows "Loading…" for 7 seconds

Sam opening `/tables/1` sees "Loading…" for 7.1 s, then "Resource was not
found". TanStack Query retries the 404 three times. Don't retry 4xx answers.

### K8 (Low): "Queued" while the worker is parsing

On a 50,000-row file the line said "Queued" for about 5 s after the worker had
claimed it, then "Importing — 0 of 50,000". Status becomes `importing` only
after the table lock (design §5.3 step 3), so the parse shows as Queued. V3
defines Queued as waiting behind another import. Say "Reading the file…" when
`claimed_at` is set.

### K9 (Low, performance): The format sidecar maps every styled empty cell

A 3.2 MB workbook with 10 data rows and 500,000 styled empty rows gave the
right answer ("10 will be added").
- Upload took **9.1 s** and the first review **9.1 s** (debug build).
- Server memory grew from 58 MB to 190 MB.
- calamine's stream skips empty cells, but `read_cell_styles` puts every
  `<c r s>` into a `HashMap`, and the upload's sheet probe reads the whole
  sheet XML too.

This re-opens item 10's concern through the sidecar: drop `<c>` elements with
no `<v>`/`<is>`/`<f>`, and stop at the row cap.

### K10 (Low, advisory for slice 2): Percent cells read as fractions shown to 1 decimal

`0.0%` cells (12.5% and 8%) are suggested as Number (Percent is slice 2).
- Stored values are correct: 0.125 and 0.08, the held value, as decision 1
  says.
- They are shown as "0.1" and "0.1", because the column takes "1 decimal
  place, as most cells show" from the percent format. 2.5% shows as "0.0".
- Re-test the same file in slice 2.

### K11 (Low): Code-read observations

- **Session-lock connection on a panic.** In `run.rs`, `run()` closes the
  session-lock connection only on its normal path. If `run_claimed` panics, or
  the Interrupted write itself errors (`?`), the `PoolConnection` goes back to
  the pool still holding the import's session lock. `line_status` would then
  show Importing until that pooled connection is recycled. Close it in a
  drop guard. Not reproduced.
- **Raw database errors reach the line.** `Stop` from `DbErr` gives "The import
  stopped: <raw database error>" on the line people see.
- **Item 5's "one retry" isn't there.** The DDL gets `lock_timeout = '30s'`
  but no retry; harmless for a new table.
- **tasks.md isn't ticked.** Slice 1's checkboxes are still `[ ]`.

## Design review items, checked in the code

| Item | In code? | Evidence |
|---|---|---|
| 1 pool | yes | `max_connections` 30 in development and test, `connect_timeout` 5 s; 5 concurrent 50,000-row imports peaked at 12 connections, other requests ≤ 37 ms |
| 2 commit before enqueue | yes | `start`: the transaction commits, then `perform_later` (run.rs 123–126) |
| 3 crash detection | yes | session `pg_advisory_lock(1, id)` on its own connection, `claimed_at` set autocommit, every status write `… WHERE status IN (…)`; seen working after `kill -9` |
| 4 one liveness function | yes | `line_status`, called by `line_view` (the only reader so far) |
| 5 run order | yes, minus retry | parse → begin → lock → importing → rights → plan (`spawn_blocking`) → DDL with `lock_timeout 30s` → batches → done in the transaction → commit |
| 6 lock order | started | two-key namespaces IMPORT < TABLE < NEW_TABLE_NAME; slice 1 uses only NEW_TABLE_NAME |
| 9 parsed-sheet LRU | yes | `ParsedSheets` in `ctx.shared_store`, capped by entries and bytes, with a TTL; parse in `spawn_blocking`; the worker re-reads the stored file |
| 10 streamed sparse rows | yes (see K9) | `worksheet_cells_reader` / `next_cell_with_formula`, `Empty` dropped, cap 51,000 rows |
| 11 .xls refused | yes | CFB sniff, `cfb` only for `EncryptedPackage`; the real `.xls` is refused with V9's exact wording |
| 12 `normalise_key` | yes (test weak, K5) | explicit 26-character class plus `to_lowercase`, hidden `k_<id>` column with the unique index on it; NBSP and İ duplicates caught in the review |
| 13 `read` / `looks_like` | yes | `suggest.rs` holds only the order and the 90 % / mostly-numbers / long-text rules; each type file has `looks_*` |
| 16 sidecar safety | yes (test weak, K5) | no-`r` handling tested by editing the zip (S17 caught), fallback to General with a log on mismatch |
| 21 no stale review | yes | `useQuery` keyed on the full choices, `keepPreviousData`; Import disabled until `settled`; the done step polls until `finished` |
| 24 test database | yes | one `fb2_loco_t_<epoch>_<pid>` per run, `Hooks::truncate` drops the `data` schema, dropped with retries; every run dropped its database |

## Hard parts probed early

- **Two imports into one new table name, same second.** Siraj and Asha both
  chose "Race" in Purchasing.
  - Asha's line is `done` with table 5 (40 rows).
  - Siraj's is `interrupted` with "Purchasing already has a table called
    Race."
  - There is one `tables` row and no stray `data.t_*`.
- **`kill -9` mid-import (50,000 × 6 rows).** Progress showed "1,000 →
  6,000 → 11,000 → 15,000 → 21,000 of 50,000 imported", and I killed it at
  21,000.
  - Afterwards there was no "Big" table, no new `data.t_*` and 0
    `added_records`.
  - The line was still `importing` with `claimed_at` set, and
    `pg_loco_queue` held a stale `processing` row.
  - After restarting, the first `GET /api/imports/7` turned it into
    `interrupted` with "The server stopped during the import. Nothing was
    saved." and `can_run_again: true` (Run again is slice 7).
- **Forced failure.** `FAIL_IMPORT_AFTER_ROW=5000` gave Interrupted, "A test
  stopped the import after row 5000.", with no table and no added records.
- **Full run, 50,000 rows.** 17.1 s from start to "50,000 added" (debug
  build); ids 1–50,000 and 50,000 added-record marks.
- **Pool and transaction.** During every import `GET /api/tables/1` answered
  in 3–37 ms, so the import transaction blocks no request. Five concurrent
  50,000-row imports (4 workers) all finished `done`, with at most 12
  connections in use.

## Browser checks (real clicks, Chromium)

| Check | Result |
|---|---|
| Try it (Siraj, Purchasing sidebar link) | passes, as in the verdict; `data.t_1`: `text, text, bigint, boolean, date`, version 1, 40 history rows "imported from suppliers.xlsx", 40 `added_records` |
| Sam (no rights) | no import links, no tables; by URL he reaches the wizard and can upload; destination shows K2's message; the server refuses the start (400); `/tables/1` → K7 |
| Asha (Purchasing only) | import link only under Purchasing; module list shows only Purchasing; imports "Asha Suppliers" (40 added) and sees only her own table; Sales by URL → K6, Import disabled |
| `suppliers.xls` (a real BIFF file) | "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that." |
| `photo.jpg` | "This file isn't a spreadsheet. Upload an .xlsx or .csv file." |
| `orders.csv` | refused, K3 |
| `suppliers-messy.xlsx` | the sheet step shows "Suppliers, chosen for you" and Notes; header row 3 with "Rows 1–2 above the header are not imported"; City "1 value had spaces around it; trimmed" / Keep them; Notes "Long or multi-line values"; Credit limit "Currency cells", "₹, as most cells show"; the `00042` Code kept; then K1 and K10 |
| `formats.xlsx` (openpyxl) | ₹ `[$₹-4009]#,##0.00` → Currency, 2 places, ₹, stored `1235.5`, shown `₹1,235.50`; number 43 with `00000` → **Text "00043"** (kept); text "00001" → Text; ms date-time → "Dates with times", "Shown to the minute, as most cells show", "Times read as India Standard Time", stored `2024-06-15 09:45:07.25+05:30`; `0.00` → Number, 2 places, stored `12.345`, shown `12.35`; `0.0%` → K10 |

## Sabotage (one at a time, through `scripts/test.sh`, restored with `git checkout`)

| # | Change | Caught by |
|---|---|---|
| S1 | Whole number reason "Whole numbers" → "Whole number" | `each_suggested_type` |
| S2 | Number ahead of Whole number in the order | `each_suggested_type`, `samples_and_counts` |
| S3 | "N will be added" counts the wrong number | `everything_fits` |
| S4 | NBSP removed from `KEY_SPACES` | **not caught** (K5) |
| S5 | `normalise_key` upper-cases instead of lower-casing | both `key_normalisation` tests |
| S6 | header = the row after the first row with ≥ 2 cells | 7 tests incl. `header_on_row_1`, `a_workbook_with_one_sheet` |
| S7 | milliseconds dropped from Excel serials | `each_date_and_time_case` |
| S8 | date-times read in UTC whatever the zone | `each_date_and_time_case`, `i_show_seconds` |
| S9 | no trimming | `each_text_case`, `im_told_about_trimmed_spaces`, `i_keep_the_spaces` |
| S10 | a number cell into Text stores the held number (`00042` → `42`) | `each_text_case` |
| S11 | no history entry written | **not caught** (history scenarios are later slices) |
| S12 | the sheet choice considers hidden sheets | **not caught** (multi-sheet scenarios are task 3.1) |
| S13 | two samples instead of three | `samples_and_counts` |
| S14 | currency note without ", as most cells show" | `the_most_common_currency` |
| S15 | no `added_records` written | **not caught** (undo is slice 6) |
| S16 | sidecar fallback switched off | **not caught** (K5) |
| S17 | sidecar: a `<c>` without `r` doesn't advance the column | `cells_without_references_keep_their_formats` |
| S18 | the worker skips its rights re-check | **not caught** (task 7.1) |

Caught 12 of 18. Of the brief's examples:
- caught: the suggested type (S1, S2), a reason text (S1, S14), the "N will
  be added" count (S3), `normalise_key` letter case (S5) and header-row
  detection (S6);
- missed: `normalise_key`'s space class (S4) and the sheet choice (S12).

Each run took 13–18 s. Every throwaway database was dropped. The builder
admits the code came before the tests. Even so, the value tests are real
table-driven tests over generated workbooks, and they are specific enough to
catch small changes.

## Scenario coverage (slice 1)

Every scenario has a test function named after it (`/// Scenario: …` plus a
snake_case name). Each asserts its THEN, with quoted wording compared exactly:

| Task | Scenario | Test asserts |
|---|---|---|
| 1.1 | A workbook with one sheet | one sheet, `chosen_sheet` "Suppliers", review on header row 1. The THEN is about navigation ("straight to choosing the header row"); asserted through the API only, seen in the browser |
| 1.2 | Header on row 1 | header row 1, names, data rows [2, 3] |
| 1.3 | Into a new table | kind "new", "Suppliers" from `suppliers-2026.xlsx`, Purchasing; passes `module_id` explicitly rather than "started from" |
| 1.4 Text | Each Text case; I'm told about trimmed spaces; I keep the spaces | every table row incl. `00042` from a `00000` number, 300 characters and NUL don't fit; "12 values had spaces around them; trimmed" + "Keep them"; 12 kept, Code still trimmed |
| 1.4 Numbers | Each case; The most common format; The most common currency; I change the currency; I change the decimal places; Cells in General format; A column changed to Currency; Rs means rupees | stored and shown per row; "2 decimal places, as most cells show"; "₹, as most cells show", "2 of 32 don't fit", "Price: is in $, not ₹ (2)"; "30 of 32 don't fit", "is in ₹, not $ (30)"; "12.345", "3 decimal places"; "12.5", "1.23E-16"; ₹, "Chosen by you"; 1200.00 / ₹1,200.00 |
| 1.4 Dates | Each case; How precisely times are shown; I show seconds; I see my time zone; I change the time zone | every row incl. 09:14:59.9999 → 09:15:00.000; "Shown to the minute, as most cells show" + Change; "14/06/2024 09:45:07"; "Times read as India Standard Time" + Change, then "Times read as UTC"; "I change the time zone" is tested at the reader with UTC choices, not through the review's override (the override path is covered by the previous test's note) |
| 1.4 Yes/No | Each Yes/No case | TRUE/FALSE cells, Yes/Y/1/true and No/N/0/false in mixed case, "maybe" doesn't fit |
| 1.5 | Each suggested type (6 of 13) | type and exact reason for Yes/No, Whole number, Number, Date & time, Date, Text |
| 1.6 | Samples and counts | 5 types, 3 samples each, "all 40 fit" on every column |
| 1.7 | Everything fits | "40 will be added", "Import 40 rows", `can_import` |
| 1.8 | The new table opens with every row | status done, "40 added", table "Suppliers", total 40, first row's cells |

Gaps (none blocking):
- There are no browser tests. The UI-shaped THENs are proved through the API
  and by hand.
- Technical tests cover item 12 and item 16 (one weak each, K5).

## Code quality (codebase-design vocabulary)

- **Deep modules behind small interfaces.**
  - `cell_values` is the strongest: one `read(cell, column, how) → Reading`
    and `display`, with one file per type (text 48, numbers 185, dates 81,
    yes_no, reasons 111, defaults 119, display 133 lines) and a typed `Value`,
    so nothing re-parses strings.
  - `spreadsheet_import` exposes `review` and `start`/`run`/`line_view`. The
    steps (header, suggest, plan, sheets) are internal, and `plan::analyse`
    is shared by the preview and the run, so the two can differ only because
    the table changed.
  - `Workbook::open → sheets / chosen_sheet / read_sheet` hides sniffing,
    calamine, the sidecar and the caps.
  - Controllers are 50–96 lines: authenticate, load `Access`, call one
    function, render a DTO.
- **One row-save path.** `records::save(txn, table, writes, note)` checks
  required and unique (normalised), inserts in multi-row batches, writes
  history and returns per-row results. A unique violation falls back
  savepoint-per-row. `RowWrite` has only `Add` so far, which is right for
  slice 1.
- **Where the domain code lives.** It is under `src/models/` (`access`,
  `records`, `table_design`, `spreadsheet_import/*`), and the pure parsers are
  in `src/spreadsheet/` (optional item 1, taken).
- **Size of the run module.** `run.rs` (637 lines) is the largest file and
  mixes start, the job, column (de)serialisation (`store_column`/`plans_from`)
  and the line view. Move `plans_from`/`store_column` beside `import_columns`
  before slices 5–7 add update mode and Run again.
- **The hand-rolled format reader.**
  - `xlsx_formats.rs` (242 lines) reads `styles.xml` and the sheet XML with
    `quick-xml`; `formats.rs` (355 lines) turns codes into
    General/Number/Percent/Currency/Date through ssfmt.
  - It is small and defensive: no-`r` cells and a missing `s` are handled,
    positions are checked against calamine, and it falls back to General.
  - Tests: one `parse_ref` unit test, the edited-zip no-`r` test (effective),
    the fallback test (vacuous, K5), and indirectly every value-table test,
    which builds real workbooks with rust_xlsxwriter formats. `formats.rs`
    has no unit tests of its own.
  - Its one weakness is K9's memory use.
- **Unsafe SQL building.**
  - Runtime identifiers come only from ids (`data.t_<id>`, `c_<id>`,
    `k_<id>`, index `t_<id>_u_<id>`) through sea-query `Alias`.
  - Values are always bound.
  - The only `format!` into SQL is `set_status`'s `IN (…)` list, built from
    string constants in the same file.
  - Table names people type are data, and a partial unique index
    `(module_id, lower(name)) WHERE deleted_at IS NULL` backs the name check.
- **Framework use.** These are Loco's own facilities: generators, SeaORM
  migrations and entities, JWT auth, the Postgres queue with `perform_later`,
  `ctx.storage`, `shared_store`, scheduler and tasks, `loco_rs::testing`, and
  `limit_payload`. Hand-rolled parts match FRAMEWORK-USAGE's list (sidecar,
  key normalisation, `access`, advisory locks), except that FRAMEWORK-USAGE
  also claims CSV through the `csv` crate (K3).

## Commands and timings (fresh clone, debug profile)

| Step | Command | Result | Time |
|---|---|---|---|
| clone | `git clone … && git checkout fa2482d` | ok | 0.1 s |
| build | `cargo build` | exit 0 | 71.8 s (cold) |
| tests, before frontend | `DATABASE_URL=… ./scripts/test.sh` | 28 unit ok; **35 of 46 integration failed** (K4); database dropped | 47.8 s (42.9 s compiling the tests) |
| local config | `./scripts/write-local-config.sh` | wrote `config/development.local.yaml` (gitignored) | <1 s |
| frontend | `pnpm install` / `pnpm build` (`tsc -b && vite build`) | ok, 445 kB JS | 1.9 s / 4.4 s |
| migrate | `cargo loco db migrate` | 13 migrations | 3.4 s |
| seed | `cargo loco db seed` | 4 users (Siraj admin), 2 modules, Asha → Purchasing | 2.5 s |
| tests | `./scripts/test.sh` | **74 passed** (28 unit, 46 integration), database dropped | 11.0 s |
| lint | `cargo clippy --all-targets -- -D warnings` | clean | 36.6 s |
| git | `git status --porcelain` | clean (local configs ignored) | — |
| run | `PORT=5187 cargo loco start --all` | server, 4 workers and scheduler; answered within 1 s | — |
| sabotage | 18 × `scripts/test.sh` | see above | 13–18 s each |
| upload / review, 50,000 rows | API | 2.1 s / 5.8 s cold, 1.9 s cached | — |
| import, 50,000 rows | API, until done | "50,000 added" | 17.1 s |

`target/` reached about 6 GB (disk went from 39 GB to 33 GB free).

## The verifier's own mistakes (disclosed)

- **Connected as `postgres` to `fb2_loco`.** My first `sed` to change the
  database name in my copy of the env file matched the user name
  (`//fb2_loco:`) instead of the database.
  - That one connection ran as `postgres` (trust auth) to database `fb2_loco`.
  - It ran a single read-only `SELECT` on `pg_roles` and
    `CREATE DATABASE fb2_loco_t_v1chk`, which I dropped straight away and
    re-created as `fb2_loco`.
  - Nothing inside `fb2_loco` was read or written.
- **The password appeared in my transcript.** One psql call printed the dev
  database URL, password included, in a zsh "no such file" error. It is in my
  transcript only, not in this file; **the owner may want to rotate the
  `fb2_loco` password.** After that, every query went through a wrapper that
  filters URLs.
- **The MCP browser was unreliable.** Its first tab stopped delivering clicks
  (not even a `click` event reached the page), and its file chooser was
  flaky. I did the Try it with the MCP tools and the rest with my own
  Playwright script: real `locator.click()` / `mouse.click()`, never
  `dispatchEvent`.
- **Upload copies inside a worktree.** The MCP only accepts uploads from its
  git-ignored `.playwright-mcp/` folder in my session's worktree. I copied the
  test files there and deleted them, and my 24 snapshot files, by name
  afterwards. No screenshot was saved in any worktree.

## Cleanup

- Stopped my server (by PID); port 5187 is free.
- Dropped `fb2_loco_t_v1chk`; every `fb2_loco_t_*` test database was dropped
  by its run. Only `fb2_loco` remains.
- Ran `cargo clean`, and removed the clone, my env copies, generated workbooks,
  logs and screenshots from the scratch folder.
- The builder's checkout and `fb2_loco` were not touched beyond the
  connection disclosed above.
